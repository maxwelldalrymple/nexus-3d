// Plays recorded runs (see sparc/recorder.py for the file layout), several at once if you like: each run
// sits in its own box, and the boxes stand side by side, touching, in one 3D space. Click a box to select
// it; the menu, timeline and charts then show and control that box (each box keeps its own settings,
// playback position and speed). Ghost boxes with a "+" around every box add another one there.
// Nodes are one instanced mesh and connections one line-segment buffer per box, so each is a single draw call.

import * as THREE from "three";
import { TrackballControls } from "three/addons/controls/TrackballControls.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { TextSprite } from "./labels.js";
import { P } from "./palette.js";
import { CustomConnections } from "./custom.js";
import { CustomPanel } from "./customPanel.js";
import { HidePanel } from "./hidePanel.js";
import { ColourPanel } from "./colourPanel.js";
import { DEFAULT_SCHEME, ResultantArrows, SPEED_SCHEMES } from "./arrows.js";
import { InputImage } from "./inputImage.js";
import { PhysicsEvents } from "./events.js";
import { VectorSpacePanel } from "./vectorSpace.js";
import { Dashboard } from "./dashboard.js";
import { classesOf } from "./classes.js";
import { setupRail } from "./rail.js";
import { AxisGizmo, spinOf } from "./gizmo.js";

const RECORDED_FPS = 30;
// all colours come from the palette (palette.js)
const LAYER_COLORS = {
  exposed: new THREE.Color(P.exposed), hidden: new THREE.Color(P.hidden), output: new THREE.Color(P.outputLit),
};
const POSITIVE = new THREE.Color(P.weightPositive);
const NEGATIVE = new THREE.Color(P.weightNegative);
const OUTPUT_DIM = new THREE.Color(P.outputDim); // output node the network gives ~0% ...
const OUTPUT_LIT = new THREE.Color(P.outputLit); // ... and ~100%

const el = (id) => document.getElementById(id);
const ui = {
  run: el("run"), stats: el("stats"), play: el("play"), frame: el("frame"),
  frameLabel: el("frame-label"), speed: el("speed"), edges: el("edges"), showEdges: el("show-edges"),
  showLabels: el("show-labels"), showOutputLabels: el("show-output-labels"), showResultants: el("show-resultants"),
  sizeByMass: el("size-by-mass"), showFlashes: el("show-flashes"), showNewLinks: el("show-new-links"),
  showPrunedLinks: el("show-pruned-links"), showRewireNodes: el("show-rewire-nodes"),
  physicsReadout: el("physics-readout"), trainingReadout: el("training-readout"),
  showFiring: el("show-firing"), tick: el("tick"), tickLabel: el("tick-label"), arrowScheme: el("arrow-scheme"), arrowLegend: el("arrow-legend"), showOutputs: el("show-outputs"), showExposed: el("show-exposed"), showHidden: el("show-hidden"), showImage: el("show-image"), showImageCaption: el("show-image-caption"),
  edgesLabel: el("edges-label"), message: el("message"),
};

// ---------- scene ----------

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.localClippingEnabled = true; // each box can be cut down to a window (Box size)
renderer.setSize(window.innerWidth, window.innerHeight);
el("scene").appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(P.background);
scene.add(new THREE.AmbientLight(0xffffff, 1.0));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(1, 2, 1.5);
scene.add(sun);

// soft studio lighting for the gold metal to reflect (metal with nothing to reflect looks flat and dark)
const goldReflections = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;

const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 1, 20000);
// trackball: the view turns freely about every axis (over the top too, never flipping); left drag turns, right
// drag or Shift + drag pans, the wheel zooms; a little glide after letting go
const controls = new TrackballControls(camera, renderer.domElement);
controls.rotateSpeed = 3;
controls.zoomSpeed = 1.2;
controls.panSpeed = 0.8;
controls.dynamicDampingFactor = 0.15;
controls.keys = ["", "", "ShiftLeft"]; // [turn, zoom, pan]: holding Shift pans

// side panels stop above the bottom bar, whose height depends on how its controls wrap
const dashboard = new Dashboard();

// show / hide the two side panels (narrow screens start with the charts tucked away)
const panelSyncs = [];
for (const [button, cls] of [["toggle-sidebar", "no-sidebar"], ["toggle-dashboard", "no-dashboard"]]) {
  const b = document.getElementById(button);
  const sync = () => b.classList.toggle("on", !document.body.classList.contains(cls));
  b.addEventListener("click", () => { document.body.classList.toggle(cls); sync(); });
  if (cls === "no-dashboard" && window.innerWidth < 1100) document.body.classList.add(cls); // room for the scene
  if (cls === "no-sidebar" && window.innerWidth < 640) document.body.classList.add(cls);
  panelSyncs.push(sync);
  sync();
}


const rail = setupRail(); // the settings: labelled icons on the left, each opening its own panel

const controlsBar = document.getElementById("controls");
const topBar = document.getElementById("topbar");
function fitPanels() {
  document.documentElement.style.setProperty("--controls-h", `${controlsBar.offsetHeight}px`);
  document.documentElement.style.setProperty("--topbar-h", `${topBar.offsetHeight}px`);
}
new ResizeObserver(fitPanels).observe(controlsBar);
new ResizeObserver(fitPanels).observe(topBar);

window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  controls.handleResize();
  for (const box of boxes) {
    withBox(box, () => {
      custom?.setResolution(window.innerWidth, window.innerHeight);
      arrows?.setResolution(window.innerWidth, window.innerHeight);
      physicsEvents?.setResolution(window.innerWidth, window.innerHeight);
    });
  }
});

// ---------- state ----------

let run = null; // loaded run data
let nodesMesh = null;
let edgeLines = null;
let glowMesh = null; // soft yellow glow around firing neurons (spiking runs)
let goldMesh = null; // growing neurons, drawn as polished gold metal instead of a flat colour
let isGold = new Uint8Array(0); // per frame: 1 for nodes drawn in gold
let boundsBox = null;
let pickMesh = null; // invisible solid box for clicking on the box
let boxLabel = null; // the label floating above the box: model and run
let sliceMesh = null; // solid caps: the disc where each face of a cut-down box slices through a node
let clipPlanes = []; // this box's six cutting planes (empty while it shows the whole box)
let nodeSizes = new Float32Array(0); // per frame: each node's drawn scale (0 = not drawn)
let labels = null; // group of sprites, one per node, named with the node id (A0, B0, ...)
let labelOffset = 0;
let custom = null; // custom connections for this run (see custom.js)
let arrows = null; // resultant vector arrows, when the run recorded them (see arrows.js)
let inputImage = null; // the digit on the left wall, when the run has one (see inputImage.js)
let physicsEvents = null; // collision flashes and new connections, for collision-physics runs (see events.js)
let physical = null; // collision-physics settings when node sizes are real collision spheres
let weightOffsets = []; // where each weight snapshot starts in weights.bin (snapshots grow with new connections)
let playing = true;
let backwards = false; // play from the end towards the start
let rangeStart = 0; // the part of the run to watch: playback loops between these frames
let rangeEnd = 0;
let time = 0; // playback position in frames (fractional, for smooth interpolation)
let edgeOrder = null; // connection indices sorted strongest first
let edgesShown = 0;
let weightSnapshot = -1;
let sortedColors = null; // line colours in strongest-first order, for the active weight snapshot
let colorsPacked = false; // true while the colour buffer is rearranged for hidden nodes

let current = new Float32Array(0); // interpolated positions for this render frame
let isOutput = new Uint8Array(0); // 1 for nodes in the pinned output row
let shownMask = new Uint8Array(0); // per frame: 1 if the node is drawn
let layerKind = []; // per node: "exposed", "hidden" or "output"
let nodeSpeed = new Float32Array(0); // per frame: how far each node moves to the next frame
let group = null; // the box being worked on: everything of its run hangs off this group, placed in its grid slot
let isSel = true; // true while the box being worked on is the selected one (only it writes to the menus)

// ---------- loading ----------

async function fetchBin(url, Type) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return new Type(await res.arrayBuffer());
}

async function loadRun(name) {
  ui.message.textContent = `Loading ${name}…`;
  const base = `../runs/${encodeURIComponent(name)}/`;
  const manifest = await (await fetch(base + "manifest.json")).json();
  const [edges, positions, weights, biases] = await Promise.all([
    fetchBin(base + "edges.bin", Uint32Array),
    fetchBin(base + "positions.bin", Float32Array),
    fetchBin(base + "weights.bin", Float32Array),
    fetchBin(base + "biases.bin", Float32Array),
  ]);
  const resultants = manifest.resultants ? await fetchBin(base + "resultants.bin", Float32Array) : null;
  // one image for the whole run, or one per frame when the run learns the whole data set
  const image = manifest.input_image
    ? await fetchBin(base + (manifest.input_image.per_frame ? "images.bin" : "image.bin"), Uint8Array)
    : null;
  const collisions = manifest.collisions ? await fetchBin(base + "collisions.bin", Float32Array) : null;
  const spiking = manifest.extras?.spikes
    ? {
        ticks: manifest.extras.spikes.shape[0],
        spikes: await fetchBin(base + "spikes.bin", Uint8Array),
        charge: await fetchBin(base + "charge.bin", Uint8Array),
      }
    : null;
  // older runs: fixed connections, every snapshot the full set
  manifest.edge_counts ??= new Array(manifest.frames).fill(manifest.edges);
  // when each connection exists: first frame, and the frame it was pruned (-1 = to the end).
  // Older runs only ever added connections, so derive it from how many existed each frame.
  let edgeBorn, edgeDied;
  if (manifest.edge_life) {
    const life = await fetchBin(base + "edge_life.bin", Int32Array);
    edgeBorn = new Int32Array(manifest.edges);
    edgeDied = new Int32Array(manifest.edges);
    for (let k = 0; k < manifest.edges; k++) [edgeBorn[k], edgeDied[k]] = [life[k * 2], life[k * 2 + 1]];
  } else {
    edgeBorn = new Int32Array(manifest.edges);
    edgeDied = new Int32Array(manifest.edges).fill(-1);
    let k = 0;
    manifest.edge_counts.forEach((count, f) => { for (; k < count; k++) edgeBorn[k] = f; });
  }
  manifest.weight_counts ??= manifest.weight_frames.map(() => manifest.edges);
  ui.message.textContent = "";
  return { name, manifest, edges, positions, weights, biases, resultants, image, collisions, spiking, edgeBorn, edgeDied,
    fit: fitBoxes(positions, manifest) };
}

// absolute arrow length: one force for the whole run gets the longest arrow, the 99th percentile of every moving
// node's force over all frames (so a single outlier, like the first learning push, doesn't shrink the rest)
function arrowReference(run) {
  if (run.arrowRef == null) {
    const { nodes } = run.manifest, r = run.resultants, pinned = run.manifest.layers.map((l) => l.kind === "output");
    const mags = [];
    for (let i = 0; i < r.length / 3; i++) {
      if (pinned[run.manifest.node_layer[i % nodes]]) continue;
      mags.push(Math.hypot(r[i * 3], r[i * 3 + 1], r[i * 3 + 2]));
    }
    mags.sort((a, b) => a - b);
    run.arrowRef = mags[Math.floor(mags.length * 0.99)] || 1;
  }
  return run.arrowRef;
}

// the box as drawn: from the furthest any shown node gets on each side, over every frame (a network that shrinks as it
// learns would otherwise poke out of a box fitted to its last frame), plus 20% of that span as padding on each side,
// so the outline hugs the network instead of the simulation's full space.
// Two fits: with the answer row, and without it (it is hidden by default, and would pad only the right side)
const FIT_PADDING = 0.2;
function fitBoxes(positions, manifest) {
  const isAnswer = (i) => manifest.layers[manifest.node_layer[i]].kind === "output";
  const n = manifest.nodes;
  return { withAnswers: fitBox(positions, manifest.bounds, () => true, n),
    withoutAnswers: fitBox(positions, manifest.bounds, (i) => !isAnswer(i), n) };
}
function fitBox(positions, bounds, include, nodes) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length / 3; i++) {
    if (!include(i % nodes)) continue;
    for (let k = 0; k < 3; k++) {
      const v = positions[i * 3 + k];
      if (v < lo[k]) lo[k] = v;
      if (v > hi[k]) hi[k] = v;
    }
  }
  return [0, 1, 2].map((k) => {
    const span = Math.max(hi[k] - lo[k], bounds[k] * 0.05); // a flat layer still gets some depth
    const mid = (lo[k] + hi[k]) / 2;
    return [mid - span * (0.5 + FIT_PADDING), mid + span * (0.5 + FIT_PADDING)];
  });
}

// index of the snapshot in effect at `frame` (last snapshot that started at or before it)
function snapshotAt(starts, frame) {
  let i = 0;
  while (i + 1 < starts.length && starts[i + 1] <= frame) i++;
  return i;
}

// ---------- building the scene for a run ----------

function clearRun() {
  for (const obj of [nodesMesh, glowMesh, goldMesh, edgeLines, boundsBox, pickMesh]) {
    if (!obj) continue;
    group.remove(obj);
    obj.geometry.dispose();
    obj.material.dispose();
  }
  if (labels) {
    group.remove(labels);
    for (const sprite of labels.children) sprite.dispose();
    labels = null;
  }
  if (sliceMesh) {
    group.remove(sliceMesh);
    sliceMesh.geometry.dispose();
    sliceMesh.material.dispose();
    sliceMesh = null;
  }
  if (boxLabel) {
    group.remove(boxLabel);
    boxLabel.dispose();
    boxLabel = null;
  }
  const axes = group.userData.axes;
  if (axes) { // the X, Y, Z marker at the corner: the next run makes its own
    group.remove(axes);
    for (const part of axes.children) {
      if (part.dispose) part.dispose(); // a letter
      else { part.geometry.dispose(); part.material.dispose(); } // a line
    }
    group.userData.axes = null;
  }
  custom?.dispose();
  custom = null;
  arrows?.dispose();
  arrows = null;
  inputImage?.dispose();
  inputImage = null;
  physicsEvents?.dispose();
  physicsEvents = null;
}

// which model a run holds: recorded by sparc.run; older runs are named from how they were made
function modelName(manifest) {
  if (manifest.model) return manifest.model.replace(/^SPARC-(\d)/, "SPARC-dev-$1"); // runs recorded before the rename
  const full = manifest.neurons && manifest.physics?.mode === "dynamics" && manifest.rewiring;
  return full ? "SPARC-dev-1" : "SPARC-dev-1 variant";
}

// the name shown for each node: E (exposed) or H (hidden) in front of its id, e.g. EA0, HB2; the
// output row keeps its plain 0-9
function displayNames(manifest) {
  const { short, digits } = classesOf(manifest);
  let answer = 0; // answer nodes are named for what they stand for: 0-9 for digits, Liver, Cat, ... otherwise
  return manifest.node_ids.map((id, i) => {
    const kind = manifest.layers[manifest.node_layer[i]].kind;
    if (kind === "exposed") return `E${id}`;
    if (kind === "hidden") return `H${id}`;
    const name = digits ? id : short[answer] ?? id;
    answer++;
    return name;
  });
}

function buildRun() {
  clearRun();
  const { manifest } = run;
  const n = manifest.nodes;
  const e = manifest.edges;
  const [bx, by, bz] = manifest.bounds;

  // node size: with collision physics, the real collision sphere (largest = max_radius);
  // otherwise a bit smaller as networks get denser, so big runs don't turn into blobs
  physical = manifest.physics?.mode === "dynamics" ? manifest.physics : null;
  const radius = physical ? physical.max_radius : Math.max(3, Math.min(12, 80 / Math.cbrt(n)));
  weightOffsets = [];
  manifest.weight_counts.reduce((offset, count) => (weightOffsets.push(offset), offset + count), 0);
  const sphere = new THREE.SphereGeometry(radius, 16, 12);
  // both sides drawn, so a node the box cuts through still looks solid
  nodesMesh = new THREE.InstancedMesh(sphere, new THREE.MeshStandardMaterial({ roughness: 0.45, side: THREE.DoubleSide }), n);
  nodesMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  for (let i = 0; i < n; i++) {
    const kind = manifest.layers[manifest.node_layer[i]].kind;
    nodesMesh.setColorAt(i, LAYER_COLORS[kind] ?? LAYER_COLORS.hidden);
  }
  nodesMesh.frustumCulled = false;
  group.add(nodesMesh);

  // real gold: a metal that reflects its surroundings (a soft studio light environment), tinted #EFBF04
  goldMesh = new THREE.InstancedMesh(
    new THREE.SphereGeometry(radius, 24, 16),
    new THREE.MeshStandardMaterial({ color: GOLD_METAL, metalness: 1, roughness: 0.28, envMap: goldReflections, envMapIntensity: 1.3, side: THREE.DoubleSide }),
    n,
  );
  goldMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  goldMesh.frustumCulled = false;
  group.add(goldMesh);
  isGold = new Uint8Array(n);

  glowMesh = new THREE.InstancedMesh(
    new THREE.SphereGeometry(radius, 16, 12),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false }),
    n,
  );
  glowMesh.setColorAt(0, FIRE_COLOR); // creates the per-neuron colour buffer
  glowMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  glowMesh.frustumCulled = false;
  glowMesh.visible = false;
  group.add(glowMesh);

  // solid caps where the box's faces cut through nodes (up to one per node per face), so a cut node looks
  // filled, never hollow; with a size of 0 they're the cross-section
  sliceMesh = new THREE.InstancedMesh(
    new THREE.CircleGeometry(1, 28),
    new THREE.MeshStandardMaterial({ roughness: 0.6, side: THREE.DoubleSide }),
    n * 6,
  );
  sliceMesh.setColorAt(0, FIRE_COLOR);
  sliceMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  sliceMesh.frustumCulled = false;
  sliceMesh.visible = false;
  group.add(sliceMesh);
  nodeSizes = new Float32Array(n);

  labels = new THREE.Group();
  const labelHeight = radius * 2.2;
  labelOffset = radius + labelHeight * 0.6;
  const names = displayNames(manifest);
  for (const name of names) labels.add(new TextSprite(name, labelHeight));
  group.add(labels);

  isOutput = new Uint8Array(n);
  for (let i = 0; i < n; i++) isOutput[i] = manifest.layers[manifest.node_layer[i]].kind === "output" ? 1 : 0;
  layerKind = Array.from(manifest.node_layer, (l) => manifest.layers[l].kind);
  shownMask = new Uint8Array(n);
  nodeSpeed = new Float32Array(n);
  biasScale = Float32Array.from(manifest.bias_scale ?? new Array(n).fill(1));
  inhibitory = new Uint8Array(n);
  for (const i of manifest.neurons?.inhibitory ?? []) inhibitory[i] = 1;
  countRewiring();
  minMass = manifest.physics?.min_mass ?? 0.01;
  outputIndex = new Int32Array(n).fill(-1);
  let nextOutput = 0;
  for (let i = 0; i < n; i++) if (isOutput[i]) outputIndex[i] = nextOutput++;

  custom = new CustomConnections(group, run, labelHeight);
  if (run.image) {
    // fills the whole left wall of the box
    const area = { yMin: 0, yMax: by, zMin: 0, zMax: bz };
    inputImage = new InputImage(group, run.image, manifest.input_image, area, labelHeight, classesOf(manifest));
  }
  if (run.resultants) {
    arrows = new ResultantArrows(group, n, radius, Math.max(bx, by, bz) / 10, isOutput);
    arrows.setScheme(ui.arrowScheme.value);
  }
  if (physical) physicsEvents = new PhysicsEvents(group, run, radius);

  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.BufferAttribute(new Float32Array(e * 6), 3).setUsage(THREE.DynamicDrawUsage));
  geom.setAttribute("color", new THREE.BufferAttribute(new Float32Array(e * 6), 3));
  edgeLines = new THREE.LineSegments(
    geom,
    new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.55,
      blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  edgeLines.frustumCulled = false;
  group.add(edgeLines);

  // the outline: the box's edges except the image face's four, which are their own loop (red when selected), so
  // the two colours never draw over each other
  const edges = new THREE.EdgesGeometry(new THREE.BoxGeometry(bx, by, bz)).getAttribute("position").array;
  const kept = [];
  for (let i = 0; i < edges.length; i += 6) {
    if (edges[i] < 0 && edges[i + 3] < 0) continue; // both ends on the low-x face: the image face draws it
    kept.push(...edges.slice(i, i + 6));
  }
  boundsBox = new THREE.LineSegments(
    new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(kept, 3)),
    new THREE.LineBasicMaterial({ color: P.box }),
  );
  boundsBox.position.set(bx / 2, by / 2, bz / 2);
  // the face the image is on (x = low end): in the box's colour, red while the box is selected; a child of the
  // outline, so it follows the box's size and window
  const [hx, hy, hz] = [bx / 2, by / 2, bz / 2];
  const imageFace = new THREE.LineLoop(
    new THREE.BufferGeometry().setFromPoints([[-hy, -hz], [hy, -hz], [hy, hz], [-hy, hz]].map(([y, z]) => new THREE.Vector3(-hx, y, z))),
    new THREE.LineBasicMaterial({ color: P.box }),
  );
  boundsBox.add(imageFace);
  group.add(boundsBox);
  // the cell's own X, Y, Z at its origin corner (the low corner of the box), shown while the cell is selected, in the
  // axis gizmo's colours; it turns with the cell, so you can always see which way its axes run
  const axesMarker = new THREE.Group();
  const reach = Math.min(bx, by, bz) * 0.3;
  [[1, 0, 0, "#ff5c6c", "X"], [0, 1, 0, "#7bd37b", "Y"], [0, 0, 1, "#5c9dff", "Z"]].forEach(([x, y, z, color, name]) => {
    const tip = new THREE.Vector3(x, y, z).multiplyScalar(reach);
    axesMarker.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), tip]),
      new THREE.LineBasicMaterial({ color, depthTest: false })));
    const label = new TextSprite(name, labelHeight * 2, color);
    label.position.copy(tip.multiplyScalar(1.15));
    label.material.depthTest = false;
    axesMarker.add(label);
  });
  axesMarker.renderOrder = 10;
  axesMarker.visible = false;
  group.add(axesMarker);
  group.userData.axes = axesMarker;
  // an invisible solid box, so clicks in the scene can find which box they hit
  pickMesh = new THREE.Mesh(new THREE.BoxGeometry(bx, by, bz), new THREE.MeshBasicMaterial({ visible: false }));
  pickMesh.position.copy(boundsBox.position);
  group.add(pickMesh);
  // the box's label, floating above its top: which model, which run
  const labelSize = Math.max(bx, bz) * 0.05;
  boxLabel = new TextSprite(`${modelName(manifest)} · ${run.name}`, labelSize);
  boxLabel.position.set(bx / 2, by + labelSize * 1.2, bz / 2);
  group.add(boxLabel);

  // show up to 50k connections by default; the slider reveals the rest (strongest first)
  edgesShown = Math.min(e, 50000);
  current = new Float32Array(n * 3);
  weightSnapshot = -1;
  // a run opens on its last frame (the trained network), still, until Play is pressed
  time = manifest.frames - 1;
  rangeStart = 0;
  rangeEnd = manifest.frames - 1;
  playing = false;
  if (isSel) showBoxInUi();
}

// the selected box's run in the menus: which switches apply to it, its run name, sizes and timeline
function showBoxInUi() {
  const { manifest } = run;
  const n = manifest.nodes;
  const e = manifest.edges;
  const names = displayNames(manifest);
  ui.showRewireNodes.disabled = !growLevel;
  ui.showRewireNodes.parentElement.classList.toggle("disabled", !growLevel);
  const hasOutputs = isOutput.some((v) => v);
  ui.showOutputs.disabled = !hasOutputs;
  ui.showOutputs.parentElement.classList.toggle("disabled", !hasOutputs);
  ui.showOutputLabels.disabled = !hasOutputs;
  ui.showOutputLabels.parentElement.classList.toggle("disabled", !hasOutputs);
  ui.showImage.disabled = !inputImage;
  ui.showImage.parentElement.classList.toggle("disabled", !inputImage);
  ui.showImageCaption.disabled = !inputImage;
  ui.showImageCaption.parentElement.classList.toggle("disabled", !inputImage);
  for (const box of [ui.showFlashes, ui.showNewLinks, ui.showPrunedLinks]) {
    box.disabled = !physicsEvents;
    box.parentElement.classList.toggle("disabled", !physicsEvents);
  }
  ui.physicsReadout.hidden = !physicsEvents;
  dashboard.load(run);
  const spiking = run.spiking;
  for (const control of [ui.showFiring, ui.tick]) control.disabled = !spiking;
  for (const label of [ui.showFiring.parentElement, ui.tick.parentElement]) label.classList.toggle("disabled", !spiking);
  ui.tick.max = String(spiking ? spiking.ticks - 1 : 0);
  ui.showResultants.disabled = !arrows;
  ui.showResultants.parentElement.classList.toggle("disabled", !arrows);
  panel.setNodeIds(manifest.node_ids, names);
  hidePanel.setRun(manifest.layers, manifest.node_layer, names, manifest.node_ids);
  colourPanel.render();
  applyCustom();
  arrows?.setScheme(ui.arrowScheme.value);
  showSchemeLegend();
  ui.run.value = run.name;
  // the model of the box you're in, under the tool's name (SPARC-dev-1, SPARC-dev-2 candidate, ...)
  document.querySelector(".brand .subtitle").textContent = `${modelName(manifest)} · ${classesOf(manifest).title}`;
  ui.edges.max = String(e);
  ui.edges.value = String(edgesShown);
  ui.frame.max = String(manifest.frames - 1);
  ui.play.textContent = playing ? "Pause" : "Play";
  showDirection();
  const startEdges = manifest.edge_counts[0];
  const endEdges = manifest.edge_counts[manifest.frames - 1];
  let grown = e > startEdges ? ` (${startEdges.toLocaleString()} at the start)` : "";
  if (manifest.rewiring) { // connections came and went: say how many at the start, at the end, and ever
    grown = ` (${startEdges.toLocaleString()} → ${endEdges.toLocaleString()}, ${e.toLocaleString()} ever)`;
  }
  const inh = manifest.neurons?.inhibitory?.length;
  const dale = inh ? ` · ${inh} inhibitory` : "";
  // short in the bar; the full story on hover
  ui.stats.textContent = `${n.toLocaleString()} nodes · ${endEdges.toLocaleString()} links · ${manifest.frames} frames`;
  ui.stats.dataset.tip = `${n.toLocaleString()} nodes${dale} · ${e.toLocaleString()} connections${grown} · ${manifest.frames} recorded frames.`;
}

// ---------- box size: cut the box down to a window, or stretch it ----------
// Each axis has a size (0..1000 of the box) and a position for the window's centre. Past 1000 (up to 2000) the
// box is stretched instead, for viewing only: positions are spread out along that axis (stretchOf), the nodes
// keep their size, and labels still give the real distances. Nothing is squashed:
// clipping planes cut every object in the box (nodes, lines, arrows, the image) at the window's faces, so
// a node on the edge shows only its inside part. A size of 0 is a cross-section: the box keeps a 1-unit
// slab and each node the plane passes through is drawn as the disc where it's cut.
const AXES = ["x", "y", "z"];
const clipUi = Object.fromEntries(AXES.map((a) => [a, {
  size: el(`clip-size-${a}`), pos: el(`clip-pos-${a}`),
  sizeLabel: el(`clip-size-${a}-label`), posLabel: el(`clip-pos-${a}-label`),
}]));
const windowLo = new Float32Array(3);
const windowHi = new Float32Array(3);
let sliceAxis = -1; // the axis cut to zero (a cross-section), or -1
const NORMALS = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];
const discQuat = [ // circles face +z; turn them to face each axis
  new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), NORMALS[0]),
  new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), NORMALS[1]),
  new THREE.Quaternion(),
];

// only one size may be 0 (a cross-section); the others then stay at least 1 unit, so the box never vanishes
for (const a of AXES) {
  clipUi[a].size.addEventListener("input", () => {
    if (Number(clipUi[a].size.value) === 0) {
      for (const b of AXES) if (b !== a && Number(clipUi[b].size.value) === 0) clipUi[b].size.value = "1";
    }
  });
}
el("clip-reset").addEventListener("click", () => {
  for (const a of AXES) {
    clipUi[a].size.value = "1000";
    clipUi[a].pos.value = "500";
  }
});

// how much each axis is stretched for viewing (1 = as recorded, 2 = twice as long)
function stretchOf() {
  return AXES.map((a) => Math.max(1, Number(clipUi[a].size.value) / 1000));
}

function insideWindow(i) {
  const s = nodeSizes[i] * (nodesMesh?.geometry.parameters.radius ?? 0);
  for (let k = 0; k < 3; k++) {
    const v = current[i * 3 + k];
    if (k === sliceAxis ? Math.abs(v - windowLo[k]) > s : v < windowLo[k] || v > windowHi[k]) return false;
  }
  return true;
}

function applyWindow() {
  const bounds = run.manifest.bounds;
  let whole = true;
  sliceAxis = -1;
  const stretch = stretchOf();
  const fit = ui.showOutputs.checked ? run.fit.withAnswers : run.fit.withoutAnswers; // only the nodes on screen
  const base = fit.map(([lo, hi], k) => [lo * stretch[k], hi * stretch[k]]); // the whole box: nodes + 20% each side
  AXES.forEach((a, k) => {
    const full = base[k][1] - base[k][0];
    const size = (Math.min(Number(clipUi[a].size.value), 1000) / 1000) * full;
    const centre = base[k][0] + (Number(clipUi[a].pos.value) / 1000) * full;
    const lo = THREE.MathUtils.clamp(centre - size / 2, base[k][0], base[k][1] - size);
    windowLo[k] = lo;
    windowHi[k] = lo + size;
    if (size < full) whole = false;
    if (size === 0) sliceAxis = k;
    if (isSel) {
      clipUi[a].sizeLabel.textContent = stretch[k] > 1
        ? `${Number(stretch[k].toFixed(2))}x stretched`
        : `${Math.round(size)} / ${Math.round(full)}`;
      clipUi[a].posLabel.textContent = size < full ? `${Math.round(lo + size / 2)}` : "–";
    }
  });
  // the outline follows the window, and so does the click target, but never thinner than 6% of the box, so a
  // box cut down to a sliver can still be clicked (and opened back up with Whole box)
  const size = [0, 1, 2].map((k) => windowHi[k] - windowLo[k]);
  boundsBox.position.set(...[0, 1, 2].map((k) => (windowLo[k] + windowHi[k]) / 2));
  boundsBox.scale.set(...[0, 1, 2].map((k) => Math.max(size[k], 1e-3) / bounds[k]));
  pickMesh.position.copy(boundsBox.position);
  pickMesh.scale.set(...[0, 1, 2].map((k) => Math.max(size[k], bounds[k] * 0.06) / bounds[k]));
  // the layout packs boxes against each other's windows (positionBoxes)
  group.userData.window = { lo: [...windowLo], hi: [...windowHi] };
  group.userData.axes?.position.set(windowLo[0], windowLo[1], windowLo[2]); // the marker sits on the box's low corner
  group.userData.full = base.map(([lo, hi]) => hi - lo); // the grid makes room for the box as drawn
  inputImage?.place(base[0][0], base[1], base[2]); // the image fills the box's left face

  // cutting planes: set in the box's own space, then carried into the world (where the box sits in the grid, and
  // however its cell is turned by a spin); a cross-section keeps a 1-unit slab
  if (whole) {
    clipPlanes.length = 0;
  } else {
    group.updateMatrixWorld();
    while (clipPlanes.length < 6) clipPlanes.push(new THREE.Plane());
    for (let k = 0; k < 3; k++) {
      const pad = k === sliceAxis ? 0.5 : 0;
      clipPlanes[k * 2].set(NORMALS[k], -(windowLo[k] - pad)).applyMatrix4(group.matrixWorld); // keeps >= lo
      clipPlanes[k * 2 + 1].set(NORMALS[k].clone().negate(), windowHi[k] + pad).applyMatrix4(group.matrixWorld); // <= hi
    }
  }
  group.traverse((obj) => {
    if (!obj.material || obj === boundsBox || obj.parent === boundsBox || obj === pickMesh || obj === boxLabel) return;
    if (obj.parent === group.userData.axes) return; // the axes marker is never cut
    if (labels && obj.parent === labels) return; // names are hidden or shown whole, never cut
    for (const m of Array.isArray(obj.material) ? obj.material : [obj.material]) {
      if (m.clippingPlanes !== clipPlanes) {
        m.clippingPlanes = clipPlanes;
        m.needsUpdate = true;
      }
    }
  });

  // caps: on every face of the window that cuts into the box, the disc where it slices each node, a hair
  // inside the face (so the cap itself isn't cut away); a cross-section has one face
  sliceMesh.visible = !whole;
  if (whole) return;
  const n = run.manifest.nodes;
  const radius = nodesMesh.geometry.parameters.radius;
  let count = 0;
  for (let k = 0; k < 3; k++) {
    const faces = k === sliceAxis ? [[windowLo[k], 0]] : [[windowLo[k], 1], [windowHi[k], -1]];
    for (const [face, inward] of faces) {
      if (k !== sliceAxis && (face <= base[k][0] || face >= base[k][1])) continue; // the box's own wall cuts nothing
      for (let i = 0; i < n; i++) {
        const r = nodeSizes[i] * radius;
        const d = Math.abs(current[i * 3 + k] - face);
        if (!(r > 0 && d < r)) continue;
        // only where the cut is inside the window on the other two axes (the cap gets clipped there anyway)
        let inside = true;
        for (let j = 0; j < 3 && inside; j++) {
          if (j !== k && (current[i * 3 + j] + r < windowLo[j] || current[i * 3 + j] - r > windowHi[j])) inside = false;
        }
        if (!inside) continue;
        const disc = Math.sqrt(r * r - d * d);
        nodePos.set(current[i * 3], current[i * 3 + 1], current[i * 3 + 2]);
        nodePos.setComponent(k, face + inward * 0.05);
        nodeScale.set(disc, disc, disc);
        matrix.compose(nodePos, discQuat[k], nodeScale);
        sliceMesh.setMatrixAt(count, matrix);
        nodesMesh.getColorAt(i, activityColor);
        sliceMesh.setColorAt(count, isGold[i] ? GROWING_COLOR : activityColor);
        count++;
      }
    }
  }
  sliceMesh.count = count;
  sliceMesh.instanceMatrix.needsUpdate = true;
  if (sliceMesh.instanceColor) sliceMesh.instanceColor.needsUpdate = true;
}

// For every frame and node, how strongly it's growing and losing connections, smoothed over time so
// colours build up and fade instead of blinking. Each new connection a node starts adds 1 to its
// "growing" level and each of its connections pruned adds 1 to its "pruned" level; both fade by
// LEVEL_FADE per frame (a running average over ~90 frames). A steady grower keeps a steady level; a
// one-off barely tints. The shiny gold switches on at GOLD_ON and off at GOLD_OFF (hysteresis), so a
// node near the edge can't flicker between gold metal and its plain colour.
function countRewiring() {
  const { manifest, edges, edgeBorn, edgeDied } = run;
  growLevel = pruneLevel = goldOn = null;
  if (!manifest.rewiring) return;
  const n = manifest.nodes;
  const frames = manifest.frames;
  const grew = new Float32Array(frames * n);
  const lost = new Float32Array(frames * n);
  for (let k = 0; k < edgeBorn.length; k++) {
    const src = edges[k * 2];
    if (edgeBorn[k] > 0) grew[edgeBorn[k] * n + src]++;
    if (edgeDied[k] >= 0 && edgeDied[k] < frames) lost[edgeDied[k] * n + src]++;
  }
  goldOn = new Uint8Array(frames * n);
  for (let f = 0; f < frames; f++) {
    for (let i = 0; i < n; i++) {
      const at = f * n + i;
      if (f > 0) {
        grew[at] += LEVEL_FADE * grew[at - n];
        lost[at] += LEVEL_FADE * lost[at - n];
      }
      const was = f > 0 && goldOn[at - n];
      goldOn[at] = grew[at] >= (was ? GOLD_OFF : GOLD_ON) ? 1 : 0;
    }
  }
  growLevel = grew;
  pruneLevel = lost;
}

// whether connection k exists at frame f (connections can grow and be pruned during a run)
function edgeAlive(k, f) {
  return run.edgeBorn[k] <= f && (run.edgeDied[k] < 0 || f < run.edgeDied[k]);
}

// sort connections strongest first and write their colours for the active weight snapshot
function applyWeights(snapshot) {
  const { manifest, weights } = run;
  const e = manifest.weight_counts[snapshot]; // connections that exist during this snapshot
  const w = weights.subarray(weightOffsets[snapshot], weightOffsets[snapshot] + e);
  let maxAbs = 1e-9;
  for (let i = 0; i < e; i++) maxAbs = Math.max(maxAbs, Math.abs(w[i]));

  edgeOrder = new Uint32Array(e);
  for (let i = 0; i < e; i++) edgeOrder[i] = i;
  edgeOrder.sort((a, b) => Math.abs(w[b]) - Math.abs(w[a]));

  sortedColors = new Float32Array(e * 6);
  const c = new THREE.Color();
  for (let k = 0; k < e; k++) {
    const val = w[edgeOrder[k]];
    const strength = 0.15 + 0.85 * (Math.abs(val) / maxAbs);
    c.copy(val >= 0 ? POSITIVE : NEGATIVE).multiplyScalar(strength);
    sortedColors.set([c.r, c.g, c.b, c.r, c.g, c.b], k * 6);
  }
  edgeLines.geometry.attributes.color.array.set(sortedColors);
  edgeLines.geometry.attributes.color.needsUpdate = true;
  colorsPacked = false;
  weightSnapshot = snapshot;
}

// ---------- per-frame update ----------

const matrix = new THREE.Matrix4();
const glowMatrix = new THREE.Matrix4();
const nodeScale = new THREE.Vector3();
const nodePos = new THREE.Vector3();
const noRotation = new THREE.Quaternion();
const outputColor = new THREE.Color();
const activityColor = new THREE.Color();
const FIRE_COLOR = new THREE.Color(P.spike); // a neuron firing
const CHARGE_COLOR = new THREE.Color(P.charge); // charge building toward threshold
const glowColor = new THREE.Color();
const BURST = [ // the glow after a spike, by ticks since it fired: [brightness, size x node]
  [1.0, 2.4], [0.55, 3.2], [0.25, 3.9],
];
// One timeline: `time` counts frames, and inside each frame the network's forward pass runs `ticks`
// ticks. With Firing on, playback walks through every tick (this many per second at 1x), so you
// watch the neurons charge and fire as the frame plays; pausing freezes everything.
const TICKS_PER_SECOND = 10;

// the tick of the current frame's forward pass that the timeline is at
function shownTick() {
  const ticks = run.spiking.ticks;
  return Math.min(ticks - 1, Math.floor((time - Math.floor(time)) * ticks));
}

// move the timeline to tick k of frame f (k may run past either end into the next/previous frame)
function goToTick(f, k) {
  const ticks = run.spiking.ticks;
  const last = run.manifest.frames - 1;
  const at = Math.max(0, Math.min(last * ticks + ticks - 1, f * ticks + k));
  time = Math.min(Math.floor(at / ticks) + ((at % ticks) + 0.5) / ticks, last + (ticks - 0.5) / ticks);
}

// per node at one tick: level = charge / threshold (0..1), fired (this tick), and age = ticks since its
// last spike (0 = this tick), for the fading burst; 255 = none recently
function neuronActivity(frame) {
  const { ticks, spikes, charge } = run.spiking;
  const n = run.manifest.nodes;
  const tick = shownTick();
  const level = new Float32Array(n);
  const fired = new Uint8Array(n);
  const age = new Uint8Array(n).fill(255);
  const at = (frame * ticks + tick) * n;
  for (let i = 0; i < n; i++) {
    fired[i] = spikes[at + i];
    level[i] = charge[at + i] / 255;
    for (let back = 0; back < BURST.length && back <= tick; back++) {
      if (spikes[at - back * n + i]) { age[i] = back; break; }
    }
  }
  return { level, fired, age };
}
let outputIndex = new Int32Array(0); // for output nodes: which answer (0..9) they are
let biasScale = new Float32Array(0); // each node's starting bias range: mass = abs(bias) / biasScale
let inhibitory = new Uint8Array(0); // lifelike runs: 1 for inhibitory neurons (Dale's law), drawn darker
// rewiring, per frame x node (see countRewiring): smoothed growing / pruned levels, and gold metal on/off
let growLevel = null;
let pruneLevel = null;
let goldOn = null;
// tuned on a 600-frame run: gold metal switches ~6 times a second at 1x (was ~37 with a hard window)
const LEVEL_FADE = Math.exp(-1 / 90); // levels fade with a ~90 frame time constant
const LEVEL_FULL = 3.0; // level at which a node shows the full colour
const GOLD_ON = 3.0; // gold metal from this growing level (a steady grower) ...
const GOLD_OFF = 1.2; // ... until it falls back below this one
const GROWING_COLOR = new THREE.Color(P.growing); // gold: firing and growing new connections
const GOLD_METAL = new THREE.Color(P.growing);
const hiddenMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
const PRUNED_COLOR = new THREE.Color(P.pruned); // connections being pruned
const GOLD_HUE = GROWING_COLOR.getHSL({}).h; // the same hues, at different brightnesses
const VIOLET_HUE = PRUNED_COLOR.getHSL({}).h;
const NEUTRAL_COLOR = new THREE.Color(P.neutral); // nodes doing neither
const MIN_SHOWN = 0.12; // weaker than this shows as neutral grey
const INHIBITORY_SHADE = P.inhibitoryShade;
let minMass = 0.01;

function updateScene() {
  const { manifest, positions, edges } = run;
  const n = manifest.nodes;
  const last = manifest.frames - 1;
  const f0 = Math.min(Math.floor(time), last);
  const f1 = Math.min(f0 + 1, last);
  const alpha = time - f0;

  // interpolate between recorded frames so playback stays smooth at any speed
  const a = positions.subarray(f0 * n * 3, (f0 + 1) * n * 3);
  const b = positions.subarray(f1 * n * 3, (f1 + 1) * n * 3);
  const stretch = stretchOf();
  for (let i = 0; i < n * 3; i++) current[i] = (a[i] + (b[i] - a[i]) * alpha) * stretch[i % 3];

  const snapshot = snapshotAt(manifest.weight_frames, f0);
  if (snapshot !== weightSnapshot) applyWeights(snapshot);

  // node size = mass = abs(bias) / the node's starting bias range (relative mass), relative to the
  // heaviest node (or all the same size when off).
  // Output-row nodes all have mass 1 and never move, so they keep one standard size.
  const sizeByMass = ui.sizeByMass.checked;
  const biasSnapshot = snapshotAt(manifest.bias_frames, f0);
  const bias = run.biases.subarray(biasSnapshot * n, (biasSnapshot + 1) * n);
  let maxMass = 1e-9;
  const massOf = (i) => Math.max(Math.abs(bias[i]) / biasScale[i], minMass);
  if (sizeByMass) for (let i = 0; i < n; i++) if (!isOutput[i]) maxMass = Math.max(maxMass, massOf(i));

  // learning: output nodes glow with the network's probability for their digit at this frame
  const training = manifest.training ? manifest.training.probs[f0] : null;
  const ownColour = colourPanel.colours(n); // the Nodes panel's colours (null: none set)
  if (training) {
    for (let i = 0; i < n; i++) {
      if (!isOutput[i] || ownColour?.[i]) continue;
      outputColor.copy(OUTPUT_DIM).lerp(OUTPUT_LIT, training[outputIndex[i]]);
      nodesMesh.setColorAt(i, outputColor);
    }
    nodesMesh.instanceColor.needsUpdate = true;
  }

  // spiking runs, one tick at a time (live or frozen): a neuron heats toward orange as its charge builds,
  // turns bright yellow on the tick it fires, and a yellow burst grows and fades over the next ticks
  const activity = run.spiking && ui.showFiring.checked ? neuronActivity(f0) : null;
  isGold.fill(0);
  for (let i = 0; i < n; i++) {
    const kind = manifest.layers[manifest.node_layer[i]].kind;
    if (training && isOutput[i] && !activity && !ownColour?.[i]) continue; // outputs keep their probability glow
    activityColor.copy(LAYER_COLORS[kind] ?? LAYER_COLORS.hidden);
    if (inhibitory[i]) activityColor.multiplyScalar(INHIBITORY_SHADE);
    if (ownColour?.[i]) activityColor.copy(ownColour[i]); // a colour of your own replaces the usual one
    if (growLevel && ui.showRewireNodes.checked && !isOutput[i]) {
      // gold/violet mode shows only gold, violet and a neutral grey: growing nodes are gold (brighter the
      // more steadily they grow; steady growers are gold metal), pruned nodes violet (brighter the more
      // they're pruned), everyone else grey. Strength changes brightness only, never the hue.
      const at = f0 * n + i;
      const grow = Math.min(growLevel[at] / LEVEL_FULL, 1);
      const pruned = Math.min(pruneLevel[at] / LEVEL_FULL, 1);
      if (goldOn[at]) {
        activityColor.copy(GROWING_COLOR);
        isGold[i] = 1; // drawn by the gold metal mesh instead
      } else if (grow >= pruned && grow > MIN_SHOWN) {
        activityColor.setHSL(GOLD_HUE, 0.97, 0.3 + 0.18 * grow);
      } else if (pruned > MIN_SHOWN) {
        activityColor.setHSL(VIOLET_HUE, 0.9, 0.35 + 0.22 * pruned);
      } else {
        activityColor.copy(NEUTRAL_COLOR);
      }
    }
    if (activity) {
      if (activity.fired[i]) activityColor.copy(FIRE_COLOR);
      else activityColor.lerp(CHARGE_COLOR, 0.85 * activity.level[i] ** 1.5);
    }
    nodesMesh.setColorAt(i, activityColor);
  }
  nodesMesh.instanceColor.needsUpdate = true;

  // which nodes are drawn: custom connections can limit them, and the output row, exposed and hidden
  // layers can each be switched off. shown is null when every node is drawn. Nodes not drawn are scaled
  // to nothing, and their connections and names go with them.
  const visible = custom.visibleNodes();
  const off = { output: !ui.showOutputs.checked, exposed: !ui.showExposed.checked, hidden: !ui.showHidden.checked };
  const picked = hidePanel.mask(n); // the Nodes panel
  let shown = null;
  if (visible || picked || off.output || off.exposed || off.hidden) {
    shown = shownMask;
    for (let i = 0; i < n; i++) {
      shown[i] = (!visible || visible.has(i)) && !off[layerKind[i]] && (!picked || picked[i]) ? 1 : 0;
    }
  }
  for (let i = 0; i < n; i++) {
    nodeSizes[i] = 0;
    if (shown && !shown[i]) {
      matrix.makeScale(0, 0, 0);
    } else {
      let s = 1;
      if (training && isOutput[i]) s = 1 + 0.8 * training[outputIndex[i]]; // the network's pick grows
      if (sizeByMass && !isOutput[i]) {
        s = physical // the true collision sphere: radius grows with the cube root of mass
          ? Math.cbrt(massOf(i) / physical.mass_ref)
          : 0.35 + 1.3 * (massOf(i) / maxMass);
      }
      if (activity && activity.fired[i]) s *= 1.4; // firing on this tick: a brief swell
      nodeSizes[i] = s;
      nodeScale.set(s, s, s);
      nodePos.set(current[i * 3], current[i * 3 + 1], current[i * 3 + 2]);
      matrix.compose(nodePos, noRotation, nodeScale);

      // the yellow glow around firing neurons
      let glow = 0;
      let glowSize = 0;
      if (activity && activity.age[i] < BURST.length) [glow, glowSize] = BURST[activity.age[i]];
      if (glow > 0) {
        nodeScale.setScalar(s * glowSize);
        glowMatrix.compose(nodePos, noRotation, nodeScale);
        glowMesh.setColorAt(i, glowColor.copy(FIRE_COLOR).multiplyScalar(glow));
      } else {
        glowMatrix.makeScale(0, 0, 0);
      }
      glowMesh.setMatrixAt(i, glowMatrix);
    }
    if (shown && !shown[i]) glowMesh.setMatrixAt(i, matrix);
    // gold nodes are drawn in metal; the plain mesh hides them, and the other way round
    goldMesh.setMatrixAt(i, isGold[i] ? matrix : hiddenMatrix);
    nodesMesh.setMatrixAt(i, isGold[i] ? hiddenMatrix : matrix);
  }
  nodesMesh.instanceMatrix.needsUpdate = true;
  goldMesh.instanceMatrix.needsUpdate = true;
  glowMesh.visible = Boolean(activity);
  glowMesh.instanceMatrix.needsUpdate = true;
  if (glowMesh.instanceColor) glowMesh.instanceColor.needsUpdate = true;

  applyWindow();

  // node names and output names have their own switches
  labels.visible = ui.showLabels.checked || ui.showOutputLabels.checked;
  if (labels.visible) {
    for (let i = 0; i < n; i++) {
      const label = labels.children[i];
      const wanted = isOutput[i] ? ui.showOutputLabels.checked : ui.showLabels.checked;
      label.visible = wanted && (!shown || shown[i] === 1) && insideWindow(i);
      label.position.set(current[i * 3], current[i * 3 + 1] + labelOffset, current[i * 3 + 2]);
    }
  }

  custom.update(current, f0, shown, (k) => edgeAlive(k, f0));
  if (physicsEvents) {
    physicsEvents.update(current, time, f0, ui.showNewLinks.checked, ui.showPrunedLinks.checked,
      ui.showFlashes.checked, shown);
    const s = physicsEvents.stats(time, f0);
    let text = `Collisions ${s.soFar.toLocaleString()} (+${s.thisFrame})`;
    if (s.newLinks) text += ` · ${s.newLinks.toLocaleString()} made by collisions`;
    const rw = manifest.rewiring;
    if (rw) {
      let grown = 0, pruned = 0;
      for (let f = 0; f <= f0; f++) { grown += rw.grown[f]; pruned += rw.pruned[f]; }
      text += ` · Connections ${manifest.edge_counts[f0].toLocaleString()} (+${grown} grown, −${pruned} pruned)`;
    }
    if (isSel) ui.physicsReadout.textContent = text;
  }
  if (inputImage) {
    inputImage.showFrame(f0);
    inputImage.visible = ui.showImage.checked;
    inputImage.caption.visible = ui.showImageCaption.checked;
  }

  if (arrows) {
    arrows.visible = ui.showResultants.checked;
    if (arrows.visible) {
      // speed = how far each node actually moves from this recorded frame to the next
      // (the last frame uses the step into it)
      const from = f0 < last ? f0 : Math.max(f0 - 1, 0);
      const to = Math.min(from + 1, last);
      for (let i = 0; i < n; i++) {
        const a = (from * n + i) * 3, b = (to * n + i) * 3;
        const dx = positions[b] - positions[a], dy = positions[b + 1] - positions[a + 1], dz = positions[b + 2] - positions[a + 2];
        nodeSpeed[i] = Math.sqrt(dx * dx + dy * dy + dz * dz);
      }
      arrows.update(current, run.resultants.subarray(f0 * n * 3, (f0 + 1) * n * 3), nodeSpeed, shown,
        el("arrow-length").value === "absolute" ? arrowReference(run) : null);
    }
  }

  if (boxLabel) boxLabel.visible = el("show-box-label").checked; // per box (View)
  if (boundsBox) boundsBox.visible = el("show-box-outline").checked; // the box's outline (and its red image face)
  if (isSel) updateMenus(f0);

  edgeLines.visible = ui.showEdges.checked;
  if (!edgeLines.visible) return; // skip the line work entirely while connections are hidden
  drawLines(f0, shown);
}

// the selected box's timeline, tick bar and charts
function updateMenus(f0) {
  const { manifest } = run;
  const last = manifest.frames - 1;
  dashboard.update(f0, {
    rewireNodes: Boolean(growLevel) && ui.showRewireNodes.checked,
    inhibitory: inhibitory.some((v) => v),
    firing: Boolean(run.spiking) && ui.showFiring.checked,
    outputs: ui.showOutputs.checked && isOutput.some((v) => v),
    exposed: ui.showExposed.checked, hidden: ui.showHidden.checked,
    edges: ui.showEdges.checked,
    newLinks: Boolean(physicsEvents) && ui.showNewLinks.checked,
    prunedLinks: Boolean(physicsEvents) && ui.showPrunedLinks.checked,
    flashes: Boolean(physicsEvents) && ui.showFlashes.checked,
    arrows: Boolean(arrows) && ui.showResultants.checked,
    arrowStops: SPEED_SCHEMES[ui.arrowScheme.value].stops,
  });
  ui.frame.value = String(f0);
  showRange();
  showSpeed();
  ui.frameLabel.textContent = `${f0} / ${last}`;
  if (run.spiking) {
    // ticks only mean something while watching firing; otherwise playback moves whole frames and the
    // bar stays still (greyed, "-") instead of jumping around
    const watching = ui.showFiring.checked;
    ui.tick.parentElement.classList.toggle("idle", !watching);
    if (watching) {
      const k = shownTick();
      ui.tick.value = String(k);
      ui.tickLabel.textContent = manifest.neurons // lifelike runs: 1 tick = 1 ms
        ? `${k + 1} / ${run.spiking.ticks} ms`
        : `${k + 1} / ${run.spiking.ticks}`;
    } else {
      ui.tick.value = "0";
      ui.tickLabel.textContent = "–";
    }
  }
  ui.edgesLabel.textContent = edgesShown.toLocaleString();
}

function drawLines(f0, shown) {
  const { edges } = run;
  // with nodes hidden, network connections only show between nodes that are still visible.
  // Lines are packed to the front of the buffer, so each line's colour slot follows its new spot.
  const linePos = edgeLines.geometry.attributes.position.array;
  const colorAttr = edgeLines.geometry.attributes.color;
  let drawn = 0;
  const drawCount = Math.min(edgesShown, edgeOrder.length); // only connections that exist by now
  for (let k = 0; k < drawCount; k++) {
    const idx = edgeOrder[k];
    if (!edgeAlive(idx, f0)) continue; // not grown yet, or already pruned
    const si = edges[idx * 2];
    const di = edges[idx * 2 + 1];
    if (shown && !(shown[si] && shown[di])) continue;
    const s = si * 3;
    const d = di * 3;
    const o = drawn * 6;
    linePos[o] = current[s]; linePos[o + 1] = current[s + 1]; linePos[o + 2] = current[s + 2];
    linePos[o + 3] = current[d]; linePos[o + 4] = current[d + 1]; linePos[o + 5] = current[d + 2];
    if (shown) colorAttr.array.set(sortedColors.subarray(k * 6, k * 6 + 6), drawn * 6);
    drawn++;
  }
  if (shown) {
    colorAttr.needsUpdate = true;
    colorsPacked = true;
  } else if (colorsPacked) {
    colorAttr.array.set(sortedColors); // back to the normal order
    colorAttr.needsUpdate = true;
    colorsPacked = false;
  }
  edgeLines.geometry.attributes.position.needsUpdate = true;
  edgeLines.geometry.attributes.position.clearUpdateRanges();
  edgeLines.geometry.attributes.position.addUpdateRange(0, drawn * 6);
  edgeLines.geometry.setDrawRange(0, drawn * 2);
  // fade lines as more are shown so dense networks don't wash out to white
  edgeLines.material.opacity = Math.min(0.3, 20 / Math.sqrt(Math.max(edgesShown, 1)));
}

// ---------- custom connections ----------

// node-name boxes: no suggestion list popping up while you type; the Down arrow opens it when you want it
for (const input of document.querySelectorAll('input[list="node-ids"]')) {
  input.removeAttribute("list");
  input.addEventListener("keydown", (ev) => {
    if (ev.key !== "ArrowDown" || input.hasAttribute("list")) return;
    input.setAttribute("list", "node-ids");
    try {
      input.showPicker();
    } catch {
      // older browsers: the next Down arrow opens it
    }
  });
  const close = () => input.removeAttribute("list");
  input.addEventListener("input", (ev) => { if (ev.inputType) close(); }); // typing (not picking a suggestion)
  input.addEventListener("blur", close);
}
const panel = new CustomPanel(applyCustom);
const hidePanel = new HidePanel(() => {}); // the scene redraws every frame and asks it for its mask
const colourPanel = new ColourPanel((text) => hidePanel.resolve(text)); // same picks, each with a colour
panel.resolvePick = (text) => hidePanel.resolve(text)?.map((i) => run.manifest.node_ids[i]) ?? null; // Groups too

function applyCustom() {
  if (!custom) return;
  Object.assign(custom, panel.options);
  custom.setGroups(panel.groups, panel.groups.map((_, g) => panel.colorOf(g)));
}

// ---------- controls ----------

// arrow colour schemes: the choice is remembered in this browser
const SCHEME_KEY = "nn3d.arrowScheme";
for (const [key, scheme] of Object.entries(SPEED_SCHEMES)) ui.arrowScheme.add(new Option(scheme.name, key));
try {
  ui.arrowScheme.value = SPEED_SCHEMES[localStorage.getItem(SCHEME_KEY)] ? localStorage.getItem(SCHEME_KEY) : DEFAULT_SCHEME;
} catch {
  ui.arrowScheme.value = DEFAULT_SCHEME;
}
function showSchemeLegend() {
  ui.arrowLegend.style.background = `linear-gradient(to right, ${SPEED_SCHEMES[ui.arrowScheme.value].stops.join(", ")})`;
}
showSchemeLegend();
ui.arrowScheme.addEventListener("change", () => {
  arrows?.setScheme(ui.arrowScheme.value);
  showSchemeLegend();
  try {
    localStorage.setItem(SCHEME_KEY, ui.arrowScheme.value);
  } catch {
    // storage unavailable; the choice lasts for this visit
  }
});

function setPlaying(value) {
  playing = value;
  ui.play.textContent = playing ? "Pause" : "Play";
}

ui.play.addEventListener("click", () => setPlaying(!playing));
function showDirection() {
  el("direction").textContent = backwards ? "◀ Backward" : "▶ Forward";
}
function flipDirection() {
  backwards = !backwards;
  showDirection();
}
el("direction").addEventListener("click", flipDirection);

// speed picker: a button showing the speed; its list opens upward (the hidden #speed select keeps the value,
// so each box still remembers its own speed)
const speedMenu = el("speed-menu");
for (const option of ui.speed.options) {
  const b = document.createElement("button");
  b.textContent = option.textContent;
  b.dataset.value = option.value;
  b.addEventListener("click", () => {
    ui.speed.value = option.value;
    speedMenu.hidden = true;
    showSpeed();
  });
  speedMenu.append(b);
}
function showSpeed() {
  el("speed-btn").textContent = ui.speed.selectedOptions[0]?.textContent ?? "1×";
  for (const b of speedMenu.children) b.classList.toggle("on", b.dataset.value === ui.speed.value);
}
el("speed-btn").addEventListener("click", () => {
  speedMenu.hidden = !speedMenu.hidden;
  showSpeed();
});
document.addEventListener("pointerdown", (ev) => { if (!ev.target.closest("#speed-picker")) speedMenu.hidden = true; });

// the watched part of the run: two handles on the timeline, the stretch between them shaded
const rangeIn = el("range-in");
const rangeOut = el("range-out");
function frameToX(f) { // a frame's position along the timeline (the slider's thumb travels inside its ends)
  const w = ui.frame.clientWidth;
  const thumb = 8;
  return thumb + ((w - 2 * thumb) * f) / Math.max(Number(ui.frame.max), 1);
}
function xToFrame(x) {
  const w = ui.frame.clientWidth;
  const thumb = 8;
  const f = ((x - thumb) / (w - 2 * thumb)) * Number(ui.frame.max);
  return Math.round(THREE.MathUtils.clamp(f, 0, Number(ui.frame.max)));
}
function showRange() {
  const last = Number(ui.frame.max);
  const full = rangeStart === 0 && rangeEnd === last;
  rangeIn.style.left = `${frameToX(rangeStart)}px`;
  rangeOut.style.left = `${frameToX(rangeEnd)}px`;
  const band = el("range-band");
  band.hidden = full;
  band.style.left = `${frameToX(rangeStart)}px`;
  band.style.width = `${frameToX(rangeEnd) - frameToX(rangeStart)}px`;
  el("range-reset").hidden = full;
}
for (const [handle, which] of [[rangeIn, "start"], [rangeOut, "end"]]) {
  handle.addEventListener("pointerdown", (ev) => {
    ev.preventDefault();
    handle.setPointerCapture(ev.pointerId);
    handle.classList.add("dragging");
  });
  handle.addEventListener("pointermove", (ev) => {
    if (!handle.hasPointerCapture(ev.pointerId)) return;
    const f = xToFrame(ev.clientX - ui.frame.getBoundingClientRect().left);
    if (which === "start") rangeStart = Math.min(f, rangeEnd);
    else rangeEnd = Math.max(f, rangeStart);
    time = which === "start" ? rangeStart : rangeEnd; // show the frame at the handle while dragging
    ui.frameLabel.textContent = `${which === "start" ? "from" : "to"} ${f}`;
    showRange();
  });
  handle.addEventListener("pointerup", (ev) => {
    handle.releasePointerCapture(ev.pointerId);
    handle.classList.remove("dragging");
  });
}
el("range-reset").addEventListener("click", () => {
  rangeStart = 0;
  rangeEnd = Number(ui.frame.max);
  showRange();
});
window.addEventListener("keydown", (ev) => {
  if (ev.target.matches?.("select, input[type=text], input[type=number], textarea")) return; // typing, not shortcuts
  if (ev.code === "Escape") return setFocus(false);
  if (ev.code === "Space") {
    // play / pause the selected box, wherever you are; a focused button would also "click" on Space and undo it
    ev.preventDefault();
    if (ev.target instanceof HTMLButtonElement) ev.target.blur();
    setPlaying(!playing);
    return;
  }
  if (!focused) return; // the other shortcuts act on the box you're in
  if ((ev.code === "ArrowRight" || ev.code === "ArrowLeft") && !ev.target.matches?.("input, select, textarea")) {
    // one frame on or back (holding the key repeats it, stepping through many); stepping pauses playback
    ev.preventDefault();
    setPlaying(false);
    const last = run ? run.manifest.frames - 1 : 0;
    time = THREE.MathUtils.clamp(Math.floor(time) + (ev.code === "ArrowRight" ? 1 : -1), 0, last);
    return;
  }
  if (ev.code === "KeyB") {
    flipDirection();
  } else if (ev.code === "KeyC") {
    ui.showEdges.checked = !ui.showEdges.checked;
  } else if (ev.code === "KeyL") {
    ui.showLabels.checked = !ui.showLabels.checked;
  } else if (ev.code === "KeyU") {
    ui.showOutputLabels.checked = !ui.showOutputLabels.checked;
  } else if (ev.code === "KeyO" && !ui.showOutputs.disabled) {
    ui.showOutputs.checked = !ui.showOutputs.checked;
  } else if (ev.code === "KeyI" && !ui.showImage.disabled) {
    ui.showImage.checked = !ui.showImage.checked;
  } else if (ev.code === "KeyK" && !ui.showFlashes.disabled) {
    ui.showFlashes.checked = !ui.showFlashes.checked;
  } else if (ev.code === "KeyN" && !ui.showNewLinks.disabled) {
    ui.showNewLinks.checked = !ui.showNewLinks.checked;
  } else if (ev.code === "KeyP" && !ui.showPrunedLinks.disabled) {
    ui.showPrunedLinks.checked = !ui.showPrunedLinks.checked;
  } else if (ev.code === "KeyG" && !ui.showRewireNodes.disabled) {
    ui.showRewireNodes.checked = !ui.showRewireNodes.checked;
  } else if (ev.code === "KeyF" && !ui.showFiring.disabled) {
    ui.showFiring.checked = !ui.showFiring.checked;
  } else if ((ev.code === "Comma" || ev.code === "Period") && !ui.tick.disabled) {
    setPlaying(false);
    ui.showFiring.checked = true;
    goToTick(Math.floor(time), shownTick() + (ev.code === "Period" ? 1 : -1));
  } else if (ev.code === "KeyM") {
    ui.sizeByMass.checked = !ui.sizeByMass.checked;
  } else if (ev.code === "KeyV" && !ui.showResultants.disabled) {
    ui.showResultants.checked = !ui.showResultants.checked;
  }
});
ui.tick.addEventListener("input", () => {
  ui.showFiring.checked = true; // looking at ticks means looking at firing
  setPlaying(false);
  goToTick(Math.floor(time), Number(ui.tick.value));
});
ui.frame.addEventListener("input", () => {
  setPlaying(false);
  time = Number(ui.frame.value);
});
ui.edges.addEventListener("input", () => { edgesShown = Number(ui.edges.value); });
ui.run.addEventListener("change", async () => {
  await start(selected, ui.run.value);
  saveLayout();
});

// ---------- boxes: several runs side by side in one space ----------

const BOX_STATE = ["run", "nodesMesh", "edgeLines", "glowMesh", "goldMesh", "isGold", "boundsBox", "pickMesh", "labels",
  "labelOffset", "boxLabel", "sliceMesh", "clipPlanes", "nodeSizes", "custom", "arrows", "inputImage", "physicsEvents", "physical", "weightOffsets", "playing", "backwards", "rangeStart", "rangeEnd", "time",
  "edgeOrder", "edgesShown", "weightSnapshot", "sortedColors", "colorsPacked", "current", "isOutput", "shownMask",
  "layerKind", "nodeSpeed", "outputIndex", "biasScale", "inhibitory", "growLevel", "pruneLevel", "goldOn", "minMass", "group"];
const boxes = [];
let selected = null;
// the menus, charts and timeline only show while you're "in" a box: click a box to go in, click empty
// space (or press Esc) to step back out and see just the space
let focused = false;
let leftBoxAt = -1e9; // when you last stepped out of a box (a double-click that starts in a box adds nothing)
function setFocus(on) {
  if (focused && !on) leftBoxAt = performance.now();
  focused = on;
  document.body.classList.toggle("no-focus", !on);
  outlineBoxes();
  queueMicrotask(showCursor); // (after the module has set up the cursor state)
}
function outlineBoxes() {
  for (const b of boxes) {
    const on = focused && b === selected;
    b.state.boundsBox?.material.color.copy(on ? SELECTED_EDGE : BOX_EDGE);
    b.state.boundsBox?.children[0]?.material.color.set(on ? IMAGE_FACE : BOX_EDGE); // the image face, red when selected
    if (b.state.group?.userData.axes) b.state.group.userData.axes.visible = on && el("show-axes-marker").checked; // X, Y, Z at its corner
  }
}
const LAYOUT_KEY = "sparc.boxes";
const SELECTED_EDGE = new THREE.Color(P.exposed); // the selected box's outline
const IMAGE_FACE = "#ff4d4f"; // the selected box's image face
el("show-axes-marker").addEventListener("change", () => outlineBoxes());
const BOX_EDGE = new THREE.Color(P.box);

// the working variables above belong to one box at a time: put a box's into them, or take them back
function unstash(box) {
  ({ run, nodesMesh, edgeLines, glowMesh, goldMesh, isGold, boundsBox, pickMesh, labels, labelOffset, boxLabel, sliceMesh, clipPlanes, nodeSizes, custom, arrows,
    inputImage, physicsEvents, physical, weightOffsets, playing, backwards, rangeStart, rangeEnd, time, edgeOrder, edgesShown, weightSnapshot,
    sortedColors, colorsPacked, current, isOutput, shownMask, layerKind, nodeSpeed, outputIndex, biasScale,
    inhibitory, growLevel, pruneLevel, goldOn, minMass, group } = box.state);
  isSel = box === selected;
}
function stash(box) {
  box.state = { run, nodesMesh, edgeLines, glowMesh, goldMesh, isGold, boundsBox, pickMesh, labels, labelOffset, boxLabel, sliceMesh, clipPlanes, nodeSizes, custom,
    arrows, inputImage, physicsEvents, physical, weightOffsets, playing, backwards, rangeStart, rangeEnd, time, edgeOrder, edgesShown, weightSnapshot,
    sortedColors, colorsPacked, current, isOutput, shownMask, layerKind, nodeSpeed, outputIndex, biasScale,
    inhibitory, growLevel, pruneLevel, goldOn, minMass, group };
  if (box === selected) {
    box.panel = { groups: panel.groups, colors: panel.colors, active: panel.active };
    box.hide = { picks: hidePanel.picks, colours: colourPanel.entries };
  }
}
// do something with one box's variables in place, then go back to the selected box's
function withBox(box, fn) {
  if (selected && box !== selected) stash(selected);
  unstash(box);
  fn();
  stash(box);
  if (selected && box !== selected) unstash(selected);
}

// a box's switches, menus and speed: the menu shows the selected box's; the others keep theirs here
const SETTING_CONTROLS = [...document.querySelectorAll("#sidebar input, #sidebar select, #speed")].filter(
  (c) => c.id && !c.closest("#vs-panel") && (c.dataset.boxSetting !== undefined || !["text", "number", "color", "range"].includes(c.type)),
);
// what a new box starts with: the page's own defaults, never the settings of the box you were in
let DEFAULT_SETTINGS = null;
function readSettings() {
  const s = {};
  for (const c of SETTING_CONTROLS) s[c.id] = c.type === "checkbox" ? c.checked : c.value;
  return s;
}
function writeSettings(s) {
  for (const c of SETTING_CONTROLS) {
    if (!(c.id in s)) continue;
    if (c.type === "checkbox") c.checked = s[c.id];
    else c.value = s[c.id];
  }
}

function newBox(row, col, runName, level = 0) {
  DEFAULT_SETTINGS ??= readSettings(); // first call happens before anything is changed
  const box = { row, col, level, runName, settings: structuredClone(DEFAULT_SETTINGS), state: null, panel: null, hide: null };
  const g = new THREE.Group();
  scene.add(g);
  box.state = { run: null, nodesMesh: null, edgeLines: null, glowMesh: null, goldMesh: null, isGold: new Uint8Array(0),
    boundsBox: null, pickMesh: null, labels: null, labelOffset: 0, boxLabel: null, sliceMesh: null, clipPlanes: [],
    nodeSizes: new Float32Array(0), custom: null, arrows: null, inputImage: null,
    physicsEvents: null, physical: null, weightOffsets: [], playing: true, backwards: false, rangeStart: 0, rangeEnd: 0, time: 0, edgeOrder: null, edgesShown: 0,
    weightSnapshot: -1, sortedColors: null, colorsPacked: false, current: new Float32Array(0),
    isOutput: new Uint8Array(0), shownMask: new Uint8Array(0), layerKind: [], nodeSpeed: new Float32Array(0),
    outputIndex: new Int32Array(0), biasScale: new Float32Array(0), inhibitory: new Uint8Array(0), growLevel: null,
    pruneLevel: null, goldOn: null, minMass: 0.01, group: g };
  return box;
}

// add a box in a grid slot; load: start its run right away (the selected box's run by default)
function addBox(row, col, runName, load = true, level = 0) {
  if (selected) stash(selected);
  const box = newBox(row, col, runName ?? selected?.runName, level);
  boxes.push(box);
  if (load) {
    select(box);
    start(box, box.runName).then(() => {
      saveLayout();
      if (selected === box && focused) focusBox(box); // a new box: glide to it once its run is in
    });
  }
  placeBoxes();
  return box;
}

function removeBox(box) {
  if (boxes.length < 2) return;
  withBox(box, () => {
    if (run) clearRun();
    scene.remove(group);
  });
  boxes.splice(boxes.indexOf(box), 1);
  if (selected === box) {
    selected = null;
    select(boxes[0]);
  }
  placeBoxes();
  saveLayout();
}

// pick a box: its settings go into the menu, its run into the run picker, its timeline into the bar
function select(box) {
  if (selected && selected !== box && boxes.includes(selected)) {
    stash(selected);
    selected.settings = readSettings();
  }
  selected = box;
  unstash(box);
  writeSettings(box.settings);
  Object.assign(panel, box.panel ? structuredClone(box.panel) : { groups: [[]], colors: [], active: 0 });
  hidePanel.picks = box.hide ? structuredClone(box.hide.picks) : [];
  colourPanel.entries = box.hide?.colours ? structuredClone(box.hide.colours) : [];
  colourPanel.render();
  gizmo.showSpin(box.spin ?? null); // the spin bar shows this cell's own spin
  if (run) showBoxInUi();
  else ui.run.value = box.runName ?? ui.run.value;
  outlineBoxes();
  el("remove-box").hidden = boxes.length < 2;
  el("box-label").textContent = boxes.length > 1 ? `Box ${boxes.indexOf(box) + 1} of ${boxes.length}` : "";
}

// boxes stand edge to edge on a grid: columns along x, rows along z, levels stacked up y (one step = one box)
function cellSize() {
  let [x, y, z] = [0, 0, 0];
  for (const b of boxes) {
    const bounds = b.state.group?.userData.full ?? b.state.run?.manifest.bounds;
    if (bounds) [x, y, z] = [Math.max(x, bounds[0]), Math.max(y, bounds[1]), Math.max(z, bounds[2])];
  }
  return [x || 1000, y || 1000, z || 1000];
}
// Boxes are packed edge to edge along each line of the grid: a stack (same column and row) packs up and down, a
// row (same row and level) packs side to side, and a column (same column and level) front to back. So when a
// box is cut down, the boxes right next to it on that axis move in to stay touching it, keeping their own size.
// Empty slots in a line count as whole boxes. Each box's visible window starts where the line puts it.
const LINES = [
  { key: "col", same: (a, b) => a.row === b.row && a.level === b.level }, // x
  { key: "level", same: (a, b) => a.col === b.col && a.row === b.row }, // y
  { key: "row", same: (a, b) => a.col === b.col && a.level === b.level }, // z
];
function windowOf(b, full) {
  return b.state.group.userData.window ?? { lo: [0, 0, 0], hi: full };
}
// where slot `at` (a box or a ghost's grid position) starts along axis k, packing the boxes in its line
function lineStart(at, k, full) {
  const { key, same } = LINES[k];
  const size = new Map();
  for (const b of boxes) {
    if (!same(b, at)) continue;
    const w = windowOf(b, full);
    size.set(b[key], w.hi[k] - w.lo[k]);
  }
  const sizeOf = (i) => size.get(i) ?? full[k];
  const i = at[key];
  let s = 0;
  if (i >= 0) for (let j = 0; j < i; j++) s += sizeOf(j);
  else for (let j = i; j < 0; j++) s -= sizeOf(j);
  return s;
}
function positionBoxes() {
  const full = cellSize();
  for (const b of boxes) {
    const w = windowOf(b, full);
    b.state.group.position.set(...[0, 1, 2].map((k) => lineStart(b, k, full) - w.lo[k]));
    orientCell(b);
  }
  for (const g of ghosts.children) g.position.set(...[0, 1, 2].map((k) => lineStart(g.userData.slot, k, full)));
}
function placeBoxes() {
  buildGhosts();
  positionBoxes();
  outlineBoxes();
  if (selected) {
    el("remove-box").hidden = boxes.length < 2;
    el("box-label").textContent = boxes.length > 1 ? `Box ${boxes.indexOf(selected) + 1} of ${boxes.length}` : "";
  }
}

// ghost boxes: a dashed outline with a "+" in every empty slot next to a box: all 8 directions around it
// on its level, and straight above and below it. They stay invisible (out of the way) and fade in only as
// the mouse comes near one, and only from the overview: while you're in a box they're off entirely. One click picks a ghost (it lights up); a double-click adds a box there and loads
// a run into it.
const ghosts = new THREE.Group();
scene.add(ghosts);
const GHOST_LIT = new THREE.Color(P.exposed);
let pickedGhost = null; // the ghost last clicked once
function lightGhost(ghost) {
  for (const g of ghosts.children) {
    const on = g === ghost;
    g.children[0].material.color.set(on ? GHOST_LIT : P.box);
    g.children[1].material.color.set(on ? GHOST_LIT : 0xffffff);
  }
  pickedGhost = ghost;
}

// fade each ghost by how near the mouse is to it on screen: fully shown with the mouse over it, gone a
// little way off (the lit ghost stays shown)
const mouse = { x: -1e6, y: -1e6 };
renderer.domElement.addEventListener("pointermove", (ev) => { mouse.x = ev.clientX; mouse.y = ev.clientY; });
renderer.domElement.addEventListener("pointerleave", () => { mouse.x = mouse.y = -1e6; });
const ghostCentre = new THREE.Vector3();
const ghostEdge = new THREE.Vector3();
function fadeGhosts() {
  const r = renderer.domElement.getBoundingClientRect();
  const toScreen = (v) => [(v.x + 1) / 2 * r.width + r.left, (1 - v.y) / 2 * r.height + r.top];
  for (const g of ghosts.children) {
    const pick = g.children[2];
    pick.getWorldPosition(ghostCentre);
    const size = pick.geometry.parameters;
    ghostEdge.copy(ghostCentre).add(new THREE.Vector3(size.width / 2, 0, 0));
    ghostCentre.project(camera);
    ghostEdge.project(camera);
    const [cx, cy] = toScreen(ghostCentre);
    const [ex, ey] = toScreen(ghostEdge);
    const radius = Math.max(Math.hypot(ex - cx, ey - cy), 40); // about half the ghost's size on screen
    const away = Math.hypot(mouse.x - cx, mouse.y - cy);
    let alpha = ghostCentre.z > 1 ? 0 : THREE.MathUtils.clamp(1 - (away - radius) / radius, 0, 1); // behind: hidden
    if (g === pickedGhost) alpha = 1;
    if (focused) alpha = 0; // working inside a box: no ghosts, so a click can't add a box by accident
    g.visible = alpha > 0.02;
    g.userData.alpha = alpha; // how close the mouse is: the clearest ghost is the one a click means
    g.userData.onPlus = alpha > 0.02 && away < radius * 0.35; // the mouse is on its + sign
    g.children[0].material.opacity = (g === pickedGhost ? 0.95 : 0.6) * alpha;
    g.children[1].material.opacity = alpha;
  }
}
function buildGhosts() {
  pickedGhost = null;
  for (const g of [...ghosts.children]) {
    ghosts.remove(g);
    g.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); o.dispose?.(); });
  }
  const [w, h, d] = cellSize();
  const taken = new Set(boxes.map((b) => `${b.row},${b.col},${b.level}`));
  const done = new Set();
  const around = [];
  for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if (dr || dc) around.push([dr, dc, 0]);
  around.push([0, 0, 1], [0, 0, -1]); // above and below
  for (const b of boxes) {
    for (const [dr, dc, dl] of around) {
      {
        const [row, col, level] = [b.row + dr, b.col + dc, b.level + dl];
        const key = `${row},${col},${level}`;
        if (taken.has(key) || done.has(key)) continue;
        done.add(key);
        const ghost = new THREE.Group();
        ghost.userData.slot = { row, col, level }; // positionBoxes puts it in place
        const outline = new THREE.LineSegments(
          new THREE.EdgesGeometry(new THREE.BoxGeometry(w, h, d)),
          new THREE.LineDashedMaterial({ color: P.box, dashSize: w / 30, gapSize: w / 40, transparent: true, opacity: 0.55 }),
        );
        outline.position.set(w / 2, h / 2, d / 2);
        outline.computeLineDistances();
        const plus = new TextSprite("+", h * 0.22, P.box);
        plus.position.set(w / 2, h / 2, d / 2);
        const pick = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ visible: false }));
        pick.position.copy(outline.position);
        pick.userData.ghost = { row, col, level };
        ghost.add(outline, plus, pick);
        ghosts.add(ghost);
      }
    }
  }
}

// clicks in the scene (not drags): pick the box under the mouse, or add one where a ghost is clicked
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let downAt = null;
function hitUnder(ev) {
  const r = renderer.domElement.getBoundingClientRect();
  pointer.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(pointer, camera);
  // what you see is what you pick: a node under the mouse picks its box
  const meshes = boxes.flatMap((b) => [b.state.nodesMesh, b.state.goldMesh]).filter(Boolean);
  const node = raycaster.intersectObjects(meshes, false)[0];
  if (node) return boxes.find((b) => b.state.nodesMesh === node.object || b.state.goldMesh === node.object).state.pickMesh;
  // the boxes the ray passes through, nearest first
  const real = raycaster.intersectObjects(boxes.map((b) => b.state.pickMesh).filter(Boolean), false);
  if (focused) {
    // inside a box (no ghosts): one you're not in already wins, since the ray to a neighbour often passes
    // through the box you're in first
    const other = real.find((h) => h.object !== selected?.state.pickMesh);
    return (other ?? real[0])?.object ?? null;
  }
  // the overview, by what you see: a ghost's + sign under the mouse is that ghost; anywhere else over a box is the
  // box; a ghost's outline only where no box is under the mouse at all
  const onPlus = ghosts.children.filter((g) => g.visible && g.userData.onPlus)
    .sort((a, b) => (b.userData.alpha ?? 0) - (a.userData.alpha ?? 0))[0];
  if (onPlus) return onPlus.children[2];
  if (real[0]) return real[0].object;
  return raycaster.intersectObjects(ghosts.children.filter((g) => g.visible).map((g) => g.children[2]), false)[0]?.object ?? null;
}
renderer.domElement.addEventListener("pointerdown", (ev) => { downAt = [ev.clientX, ev.clientY]; });
renderer.domElement.addEventListener("pointerup", (ev) => {
  if (!downAt || ev.button !== 0 || Math.hypot(ev.clientX - downAt[0], ev.clientY - downAt[1]) > 5) return;
  const hit = hitUnder(ev);
  if (!hit || hit.userData.ghost) {
    // empty space or a ghost: step back out of the box; a ghost lights up (double-click it to fill it)
    lightGhost(hit ? hit.parent : null);
    setFocus(false);
    return;
  }
  lightGhost(null);
  {
    const box = boxes.find((b) => b.state.pickMesh === hit);
    if (box && box !== selected) {
      select(box);
      saveLayout();
    }
    if (box) focusBox(box); // clicking into a box centres the camera on it
  }
  setFocus(true);
});
// the camera glides to a box: centred on it, from the same viewing direction, at a distance that fits it
let glide = null; // { fromPos, fromTarget, toPos, toTarget, t }
const GLIDE_SECONDS = 0.6;
function focusBox(box) {
  if (!box?.state.pickMesh) return;
  scene.updateMatrixWorld();
  const sphere = new THREE.Box3().setFromObject(box.state.pickMesh).getBoundingSphere(new THREE.Sphere());
  const fov = THREE.MathUtils.degToRad(camera.fov) / 2;
  const distance = (sphere.radius / Math.sin(Math.min(fov, Math.atan(Math.tan(fov) * camera.aspect)))) * 1.05;
  const direction = camera.position.clone().sub(controls.target).normalize();
  glide = {
    fromPos: camera.position.clone(), fromTarget: controls.target.clone(),
    toPos: sphere.center.clone().add(direction.multiplyScalar(distance)), toTarget: sphere.center.clone(), t: 0,
  };
}
function stepGlide(dt) {
  if (!glide) return;
  glide.t = Math.min(1, glide.t + dt / GLIDE_SECONDS);
  const k = 1 - (1 - glide.t) ** 3; // ease out
  if (glide.toView) { // swing around the target at the same distance into the new view, turning the whole
    // camera (its up too), so it arrives level, never flipped
    const q = new THREE.Quaternion().slerpQuaternions(glide.fromView, glide.toView, k);
    controls.target.lerpVectors(glide.fromTarget, glide.toTarget, k); // (the middle may move too: see spin start)
    camera.position.set(0, 0, glide.distance).applyQuaternion(q).add(controls.target);
    camera.up.set(0, 1, 0).applyQuaternion(q);
    camera.quaternion.copy(q);
  } else {
    camera.position.lerpVectors(glide.fromPos, glide.toPos, k);
  }
  controls.target.lerpVectors(glide.fromTarget, glide.toTarget, k);
  if (glide.t >= 1) glide = null;
}
// the axis gizmo: view from straight along an axis, same distance, same point in the middle
// the axis gizmo: view from straight along an axis, same distance, same point in the middle. The view turns the
// shortest way, about the axis the old and new views share (so going X -> Z keeps Y where it was, and going from
// below to X keeps Z where it was), then settles its up on the nearest axis, so it always lands square, never rolled
const AXIS_UPS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].map((v) => new THREE.Vector3(...v));
const gizmo = new AxisGizmo(camera, controls, (dir) => {
  dir.normalize();
  const target = controls.target.clone();
  const distance = camera.position.distanceTo(target);
  const from = camera.position.clone().sub(target).normalize();
  const carried = camera.up.clone().applyQuaternion(new THREE.Quaternion().setFromUnitVectors(from, dir));
  let up = null;
  for (const a of AXIS_UPS) if (Math.abs(a.dot(dir)) < 0.5 && (!up || a.dot(carried) > up.dot(carried))) up = a;
  const toView = new THREE.Quaternion().setFromRotationMatrix(
    new THREE.Matrix4().lookAt(dir.clone().multiplyScalar(distance), new THREE.Vector3(), up));
  glide = { fromPos: camera.position.clone(), fromTarget: target, toTarget: target.clone(), t: 0, distance,
    fromView: camera.quaternion.clone(), toView };
});
renderer.domElement.addEventListener("pointerdown", () => { glide = null; }); // grabbing the view stops the glide

// the mouse shows what a drag will do, like the axis gizmo: inside a box an open hand (drag to turn), a closed hand
// while turning; holding Shift (pan mode) or dragging with the right button shows the pan cross; zooming leaves
// it as it is; with no box selected the normal arrow
let shiftHeld = false, dragging = null;
function showCursor() {
  renderer.domElement.style.cursor = dragging === "pan" || (shiftHeld && !dragging) ? "move"
    : dragging === "turn" ? "grabbing" : focused ? "grab" : ""; // no box selected: the normal arrow
}
window.addEventListener("keydown", (ev) => { if (ev.key === "Shift") { shiftHeld = true; showCursor(); } });
window.addEventListener("keyup", (ev) => { if (ev.key === "Shift") { shiftHeld = false; showCursor(); } });
window.addEventListener("blur", () => { shiftHeld = false; dragging = null; showCursor(); });
renderer.domElement.addEventListener("pointerdown", (ev) => {
  dragging = ev.button === 2 || ev.shiftKey || ev.ctrlKey || ev.metaKey ? "pan" : ev.button === 0 ? "turn" : null;
  showCursor();
});
window.addEventListener("pointerup", () => { dragging = null; showCursor(); });
showCursor();

// double-click a ghost: add a box there with a run in it; double-click a box: centre on it
renderer.domElement.addEventListener("dblclick", (ev) => {
  const hit = hitUnder(ev);
  if (hit?.userData.ghost && performance.now() - leftBoxAt > 700) {
    const { row, col, level } = hit.userData.ghost;
    addBox(row, col, undefined, true, level);
    setFocus(true);
    return;
  }
  const box = hit && boxes.find((b) => b.state.pickMesh === hit);
  if (box) focusBox(box);
});

// the camera takes in every box
function frameAll() {
  scene.updateMatrixWorld();
  const all = new THREE.Box3();
  for (const b of boxes) if (b.state.pickMesh) all.expandByObject(b.state.pickMesh);
  if (all.isEmpty()) return;
  const sphere = all.getBoundingSphere(new THREE.Sphere());
  controls.target.copy(sphere.center);
  // far enough back that every box fits on screen, with room for the bars and panels over the edges of the view
  const fov = THREE.MathUtils.degToRad(camera.fov) / 2;
  const distance = (sphere.radius / Math.sin(Math.min(fov, Math.atan(Math.tan(fov) * camera.aspect)))) * 1.3;
  camera.up.set(0, 1, 0); // level again, however the view was turned
  // the standard view: side-on and level, the image face on the left and the answer side on the right (X runs left to
  // right, Y up, looking along -Z)
  camera.position.copy(sphere.center).add(new THREE.Vector3(0, 0, 1).multiplyScalar(distance));
  camera.lookAt(sphere.center);
  controls.update();
}

function saveLayout() {
  try {
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(boxes.map((b) => ({ row: b.row, col: b.col, level: b.level, run: b.runName }))));
  } catch {
    // storage unavailable; the boxes last for this visit
  }
}
function loadLayout() {
  try {
    const saved = JSON.parse(localStorage.getItem(LAYOUT_KEY));
    return Array.isArray(saved) ? saved : null;
  } catch {
    return null;
  }
}

// ---------- global settings: apply to every box ----------

const GLOBAL_KEY = "sparc.globalSettings";
const globalSettings = { boxLabels: false };
try {
  Object.assign(globalSettings, JSON.parse(localStorage.getItem(GLOBAL_KEY)) ?? {});
} catch {
  // nothing saved: the defaults
}
const GLOBAL_SWITCHES = {}; // none yet: the Settings menu stays hidden until there's one
function showGlobalSettings() {
  for (const [key, input] of Object.entries(GLOBAL_SWITCHES)) input.checked = globalSettings[key];
}
showGlobalSettings();
for (const [key, input] of Object.entries(GLOBAL_SWITCHES)) {
  input.addEventListener("change", () => {
    globalSettings[key] = input.checked;
    try {
      localStorage.setItem(GLOBAL_KEY, JSON.stringify(globalSettings));
    } catch {
      // storage unavailable; the setting lasts for this visit
    }
  });
}
el("settings-btn").addEventListener("click", () => { el("settings-panel").hidden = !el("settings-panel").hidden; });
document.addEventListener("pointerdown", (ev) => { // a click anywhere else closes the menu
  if (!ev.target.closest("#settings-menu")) el("settings-panel").hidden = true;
});

// ---------- saved layouts: every box, its run and settings, and where it is in time ----------

let runNames = [];

function captureLayout() {
  stash(selected);
  selected.settings = readSettings();
  return {
    version: 1,
    saved: new Date().toISOString(),
    focused,
    global: { ...globalSettings },
    selected: boxes.indexOf(selected),
    camera: { position: camera.position.toArray(), target: controls.target.toArray() },
    boxes: boxes.map((b) => ({
      row: b.row, col: b.col, level: b.level, run: b.runName, settings: b.settings, panel: b.panel, hide: b.hide,
      time: b.state.time, playing: b.state.playing, backwards: b.state.backwards, rangeStart: b.state.rangeStart,
      rangeEnd: b.state.rangeEnd, edgesShown: b.state.edgesShown,
    })),
  };
}

async function applyLayout(data) {
  for (const box of [...boxes]) {
    withBox(box, () => {
      if (run) clearRun();
      scene.remove(group);
    });
  }
  boxes.length = 0;
  selected = null;
  for (const b of data.boxes) {
    const name = runNames.includes(b.run) ? b.run : runNames[0];
    const box = addBox(b.row, b.col, name, false, b.level ?? 0);
    if (b.settings) box.settings = b.settings;
    box.panel = b.panel ?? null;
    box.hide = b.hide ?? null;
    box.restore = { time: b.time, playing: b.playing, backwards: b.backwards, rangeStart: b.rangeStart, rangeEnd: b.rangeEnd,
      edgesShown: b.edgesShown };
  }
  if (data.global) {
    Object.assign(globalSettings, data.global);
    showGlobalSettings();
  }
  select(boxes[data.selected] ?? boxes[0]);
  await Promise.all(boxes.map((box) => start(box, box.runName)));
  select(selected);
  setFocus(Boolean(data.focused));
  frameAll(); // every layout opens on the standard view (image face left, answers right, level), not a saved angle
  saveLayout();
}

// everything is also saved on its own (every couple of seconds and when the page closes) and put back when the
// viewer opens again, so a restart picks up exactly where you were; named layouts are for setups to keep
const SESSION_KEY = "sparc.session";
let restoring = false; // while a saved session loads, don't save the half-loaded state over it
function saveSession() {
  if (restoring || !selected || !boxes.length || boxes.some((b) => !b.state.run)) return;
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(captureLayout()));
  } catch {
    // storage unavailable; the session lasts for this visit
  }
}
function loadSession() {
  try {
    const saved = JSON.parse(localStorage.getItem(SESSION_KEY));
    return Array.isArray(saved?.boxes) && saved.boxes.length ? saved : null;
  } catch {
    return null;
  }
}
setInterval(saveSession, 2000);
window.addEventListener("pagehide", saveSession);

const layoutStatus = (text) => { el("layout-status").textContent = text; };

async function refreshLayouts() {
  const list = el("layout-list");
  try {
    const { layouts } = await (await fetch("/api/layouts")).json();
    list.replaceChildren(...layouts.map((l) => {
      const row = document.createElement("div");
      row.className = "layout-row";
      const info = document.createElement("div");
      info.className = "info";
      const when = l.saved ? new Date(l.saved).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "";
      info.innerHTML = "<b></b><span></span>";
      info.querySelector("b").textContent = l.name;
      info.querySelector("span").textContent = `${l.boxes} box${l.boxes === 1 ? "" : "es"} · ${when}`;
      const load = document.createElement("button");
      load.textContent = "Load";
      load.dataset.tip = "Open this layout: its boxes, runs, settings and moments in time, in the standard view.";
      load.addEventListener("click", async () => {
        layoutStatus(`Loading ${l.name}…`);
        await applyLayout(await (await fetch(`/api/layouts/${encodeURIComponent(l.file)}`)).json());
        el("layout-name").value = l.name;
        layoutStatus(`Loaded ${l.name}`);
      });
      const remove = document.createElement("button");
      remove.className = "icon";
      remove.textContent = "×";
      remove.dataset.tip = "Delete this saved layout.";
      remove.addEventListener("click", async () => {
        if (!confirm(`Delete the saved layout "${l.name}"?`)) return;
        await fetch(`/api/layouts/${encodeURIComponent(l.file)}`, { method: "DELETE" });
        layoutStatus(`Deleted ${l.name}`);
        refreshLayouts();
      });
      row.append(info, load, remove);
      return row;
    }));
    if (!layouts.length) layoutStatus("No saved layouts yet: name this one and press Save.");
  } catch {
    layoutStatus("Saving layouts needs the viewer's server (python -m sparc.serve).");
  }
}

async function saveCurrentLayout() {
  const name = el("layout-name").value.trim();
  if (!name) return layoutStatus("Give the layout a name first.");
  const res = await fetch("/api/layouts", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, layout: captureLayout() }),
  });
  const body = await res.json().catch(() => ({}));
  layoutStatus(res.ok ? `Saved "${name}"` : body.error || "Couldn't save the layout.");
  refreshLayouts();
}

el("layouts-btn").addEventListener("click", () => {
  const panelEl = el("layouts-panel");
  panelEl.hidden = !panelEl.hidden;
  if (!panelEl.hidden) {
    layoutStatus("");
    refreshLayouts();
    el("layout-name").focus();
  }
});
el("layout-save").addEventListener("click", saveCurrentLayout);
el("layout-name").addEventListener("keydown", (ev) => { if (ev.key === "Enter") saveCurrentLayout(); });
document.addEventListener("pointerdown", (ev) => { // a click anywhere else closes the menu
  if (!ev.target.closest("#layouts-menu")) el("layouts-panel").hidden = true;
});

el("remove-box").addEventListener("click", () => removeBox(selected));

// Reset: back to the very start - one box with the first run, default settings, the starting view (saved layouts stay)
el("reset-space").addEventListener("click", async () => {
  if (!confirm("Start over? Every box and its settings are cleared and you're back to the starting view. Saved layouts are kept.")) return;
  restoring = true;
  try {
    await applyLayout({ boxes: [{ row: 0, col: 0, level: 0, run: runNames[0] }], selected: 0, focused: false });
  } finally {
    restoring = false;
  }
  saveSession();
});
el("frame-all").addEventListener("click", frameAll);

// ---------- main loop ----------

const clock = new THREE.Clock();

function advance(dt) {
  if (!run) return;
  const last = run.manifest.frames - 1;
  if (playing && last > 0) {
    // with Firing on, play every tick of every frame; otherwise whole frames
    const framesPerSecond = run.spiking && ui.showFiring.checked
      ? TICKS_PER_SECOND / run.spiking.ticks
      : RECORDED_FPS;
    time += dt * framesPerSecond * Number(ui.speed.value) * (backwards ? -1 : 1);
    // loop the run either way (the last frame plays its ticks too); at high speeds one step can pass the end
    // (or the start) more than once
    // only the watched part (the handles); the end frame plays its ticks too
    const span = rangeEnd + 1 - rangeStart;
    if (time > rangeEnd + 1 - 1e-6 || time < rangeStart) time = rangeStart + ((((time - rangeStart) % span) + span) % span);
  }
  updateScene();
}

// Idle when still: with nothing moving (no playback, glide, spin or camera motion) and nothing touched for a moment,
// the viewer stops redrawing, so it leaves the computer alone. Any input wakes it at once.
let awakeUntil = 0;
const wake = () => { awakeUntil = performance.now() + 1500; }; // long enough for glides, damping and fades to finish
for (const type of ["pointerdown", "pointermove", "pointerup", "wheel", "keydown", "keyup", "input", "change", "resize", "focus"]) {
  window.addEventListener(type, wake, { capture: true, passive: true });
}
const lastView = new THREE.Matrix4();
function busy() {
  // (a cell shown as its solid is still: only slower spins need redrawing)
  if (playing || glide || boxes.some((b) => (b.spin && !b.spin.solid) || (b !== selected && b.state.playing))) return true;
  const moved = !lastView.equals(camera.matrixWorld); // e.g. the controls still gliding after a drag
  lastView.copy(camera.matrixWorld);
  return moved;
}

function loop() {
  requestAnimationFrame(loop);
  if (!busy() && performance.now() > awakeUntil) {
    clock.getDelta(); // so the next real frame doesn't jump
    return;
  }
  const dt = Math.min(clock.getDelta(), 0.1);
  if (selected) {
    positionBoxes();
    // the other boxes: each with its own settings put into the (hidden) controls while it draws
    stash(selected);
    selected.settings = readSettings();
    for (const box of boxes) {
      if (box === selected) continue;
      unstash(box);
      writeSettings(box.settings);
      advance(dt);
      stash(box);
    }
    unstash(selected);
    writeSettings(selected.settings);
    advance(dt);
  }
  stepGlide(dt);
  controls.update();
  fadeGhosts();
  // spinning cells: how far each turns this frame (a spin waits for the view to settle onto its axis)
  let most = 0;
  for (const b of boxes) {
    if (!b.spin) continue;
    // fast enough to be a blur of whole turns: the cell is shown as its solid of revolution instead (built once)
    b.spin.solid = spinOf(b.spin.power) >= SOLID_FROM;
    b.spin.delta = glide || b.spin.solid ? 0 : spinOf(b.spin.power) * dt;
    most = Math.max(most, b.spin.delta);
  }
  showSolids();
  if (most > BLUR_FROM) renderSpin(most); // slow spins draw plainly; from a few degrees a frame, blended
  else {
    for (const b of boxes) if (b.spin && !b.spin.solid) turnCell(b, b.spin.angle + b.spin.delta);
    renderer.render(scene, camera);
  }
  hideSolids();
  gizmo.update();
}

// ---------- the infinite-speed solid ----------
// Spun fast enough, every neuron sweeps a full ring every frame, so the cell looks like a fixed solid: a ring (torus)
// per neuron around the spin axis, at the neuron's height along the axis, as wide as its distance from the axis and
// as thick as the neuron, in its colour. That solid is built once (again only if the neurons move: playback) and
// drawn instead of the cell, so it costs nothing to show and the view can still be turned freely around it.
const SOLID_FROM = 2 * Math.PI * 60; // radians per second: a whole turn every frame at 60 frames a second
const SOLID_MATERIAL = new THREE.MeshStandardMaterial({ roughness: 0.45, vertexColors: true, side: THREE.DoubleSide });
const solidHidden = [];
function solidOf(b) {
  const st = b.state, g = st.group;
  const key = `${st.time}|${b.spin.axis.toArray()}|${st.shownMask?.join("")}`;
  if (b.solid?.key === key) return b.solid.mesh;
  if (b.solid) { g.remove(b.solid.mesh); b.solid.mesh.geometry.dispose(); b.solid.mesh.material.dispose(); }
  // in the cell's own space: its middle (the centre of its neurons), and the axis as seen from inside the turned cell
  const mid = pivotOf(b);
  const axis = b.spin.axis.clone().applyQuaternion(b.spin.base.clone().invert()).normalize();
  const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), axis); // a torus lies around z
  const base = st.nodesMesh.geometry.parameters.radius;
  const colour = new THREE.Color(), parts = [];
  for (let i = 0; i < st.current.length / 3; i++) {
    if (st.shownMask && !st.shownMask[i]) continue;
    const p = new THREE.Vector3(st.current[i * 3], st.current[i * 3 + 1], st.current[i * 3 + 2]).sub(mid);
    const h = p.dot(axis);
    const ring = Math.max(p.clone().addScaledVector(axis, -h).length(), 0.01); // distance from the axis
    const tube = base * (st.nodeSizes?.[i] || 1);
    const torus = new THREE.TorusGeometry(ring, tube, 10, Math.min(96, Math.max(16, Math.round(ring / 4))));
    torus.applyQuaternion(turn).translate(mid.x + axis.x * h, mid.y + axis.y * h, mid.z + axis.z * h);
    st.nodesMesh.getColorAt(i, colour);
    const n = torus.getAttribute("position").count, c = new Float32Array(n * 3);
    for (let v = 0; v < n; v++) c.set([colour.r, colour.g, colour.b], v * 3);
    torus.setAttribute("color", new THREE.BufferAttribute(c, 3));
    parts.push(torus);
  }
  const mesh = new THREE.Mesh(parts.length ? mergeGeometries(parts) : new THREE.BufferGeometry(), SOLID_MATERIAL.clone()); // its own: cutting planes are per cell
  for (const t of parts) t.dispose();
  b.solid = { key, mesh };
  g.add(mesh);
  return mesh;
}
// just for the render: in a solid cell everything else is hidden (and the cell held still at its pre-spin turn)
function showSolids() {
  for (const b of boxes) {
    const g = b.state.group;
    if (!g) continue;
    if (!b.spin?.solid) {
      if (b.solid) b.solid.mesh.visible = false;
      continue;
    }
    if (b.turned !== b.spin.base) { // hold the cell at how it was turned when the spin began
      b.spin.angle = 0;
      b.turned = b.spin.base;
      positionBoxes();
    }
    const mesh = solidOf(b);
    for (const obj of g.children) {
      if (obj === mesh || !obj.visible) continue;
      obj.visible = false;
      solidHidden.push(obj);
    }
    mesh.visible = true;
  }
}
function hideSolids() {
  for (const obj of solidHidden) obj.visible = true;
  solidHidden.length = 0;
}

// ---------- spinning cells ----------
// Each cell can spin on its own, in its own spot: the cell turns about its own middle (the camera stays put, and its
// neighbours don't move). box.spin = { axis (world direction), name, power (the bar's 0..1000), angle, base (how the
// cell was turned when this spin began) }; box.turned = how it is turned now (kept when it stops).
function orientCell(box) {
  const group = box.state.group;
  if (!group) return;
  const q = box.turned ?? IDENTITY;
  const mid = pivotOf(box);
  group.quaternion.copy(q);
  group.position.add(mid.clone().sub(mid.clone().applyQuaternion(q))); // about its own middle, not its corner
}
// the middle a cell spins about, in its own space: the centre of its neurons (where they are when the spin begins),
// so the spin axis runs through the network itself and nothing wobbles around it
function pivotOf(box) {
  if (box.spin?.pivot) return box.spin.pivot;
  const cur = box.state.current;
  const c = new THREE.Vector3();
  if (!cur?.length) return c;
  for (let i = 0; i < cur.length; i += 3) c.add(new THREE.Vector3(cur[i], cur[i + 1], cur[i + 2]));
  c.divideScalar(cur.length / 3);
  if (box.spin) box.spin.pivot = c;
  return c;
}
const IDENTITY = new THREE.Quaternion();
function turnCell(box, angle) {
  const s = box.spin;
  s.angle = angle % (2 * Math.PI);
  box.turned = new THREE.Quaternion().setFromAxisAngle(s.axis, s.angle).multiply(s.base);
  const g = box.state.group;
  if (g) {
    g.quaternion.identity(); // back to its unturned spot, then turned in place
    positionBoxes();
  }
}
gizmo.onSpin = (axis, power) => {
  if (!selected) return;
  // a new spin always starts from the cell's own straight position, so it turns squarely about the axis you picked;
  // whatever turn an earlier spin left it at is dropped, never added on top
  selected.spin = { axis: axis.dir.clone().normalize(), name: axis.name, power, angle: 0, base: IDENTITY.clone() };
  selected.turned = null;
  gizmo.showSpin(selected.spin);
  squareUpTo(axis.dir);
};
gizmo.onSpeed = (power) => {
  if (selected?.spin) selected.spin.power = power;
};
gizmo.onStop = () => {
  if (selected) selected.spin = null; // stays turned where it stopped
  gizmo.showSpin(null);
};
gizmo.onReset = () => {
  if (!selected) return;
  selected.spin = null;
  selected.turned = null;
  selected.state.group?.quaternion.identity();
  positionBoxes();
  gizmo.showSpin(null);
};

// starting a spin: the view centres on the cell's neurons (what it spins about) and squares up to the axis, keeping
// it the way it already lay on screen: an axis running across the screen stays across (level, side-on), one running
// up stays up, and when you were looking along it the view looks straight down it. Always square to the cell's axes.
function squareUpTo(axis) {
  const box = selected ?? boxes[0];
  const g = box?.state.group;
  if (!g) return;
  scene.updateMatrixWorld();
  const centre = g.localToWorld(pivotOf(box).clone());
  const distance = camera.position.distanceTo(controls.target);
  const view = camera.position.clone().sub(controls.target).normalize();
  // the straight axis nearest to v that is square to everything in perpTo; for a slanted spin axis (the screen's
  // vertical at an angle) there may be none, and then the view just keeps v, made square to perpTo
  const square = (v, perpTo) => {
    const ok = AXIS_UPS.filter((a) => perpTo.every((p) => Math.abs(a.dot(p)) < 0.5));
    if (ok.length) return ok.reduce((b, a) => (a.dot(v) > b.dot(v) ? a : b));
    const w = v.clone();
    for (const p of perpTo) w.addScaledVector(p, -w.dot(p));
    return w.lengthSq() > 1e-6 ? w.normalize() : new THREE.Vector3(0, 0, 1).cross(perpTo[0]).normalize();
  };
  let dir, up;
  if (Math.abs(view.dot(axis)) > 0.9) { // looking down the axis: straight down it
    dir = axis.clone().multiplyScalar(Math.sign(view.dot(axis)));
    up = square(camera.up, [dir]);
  } else if (Math.abs(camera.up.dot(axis)) > 0.7) { // the axis runs up the screen: keep it straight up
    up = axis.clone().multiplyScalar(Math.sign(camera.up.dot(axis)));
    dir = square(view, [axis]);
  } else { // the axis runs across the screen: keep it level, look at the cell side-on
    up = square(camera.up, [axis]);
    dir = square(view, [axis, up]);
  }
  const toView = new THREE.Quaternion().setFromRotationMatrix(
    new THREE.Matrix4().lookAt(dir.clone().multiplyScalar(distance), new THREE.Vector3(), up));
  glide = { fromPos: camera.position.clone(), fromTarget: controls.target.clone(), toTarget: centre, t: 0, distance,
    fromView: camera.quaternion.clone(), toView };
}

// A fast spin, drawn so it reads: each frame holds every in-between angle of the turn it covers (no jumping, which
// strobes and looks like it turns the wrong way or about another axis). Each pixel keeps its brightest value over
// those angles, so what the cell sweeps through stays fully visible; from one turn a frame up (60+ turns a second)
// every frame holds a whole turn and the cell reads as one solid shape of revolution.
const BLUR_STEP = 0.03; // radians between blended angles (finer looks smoother, costs more)
const BLUR_FROM = 0.08; // radians a frame (about 5 degrees) from which a spin is blended
const BLUR_MAX = 48; // blended angles per frame at most
const BLUR_SCALE = 0.5; // the blended frames are drawn at half resolution (the blur hides it; 4x less to draw)
let blurTargets = null;
const blurCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const blurQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2),
  new THREE.MeshBasicMaterial({ depthTest: false, depthWrite: false, toneMapped: false }));
const blurScene = new THREE.Scene().add(blurQuad);
const KEEP_BRIGHTEST = { blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation,
  blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor };
function renderSpin(most) {
  const size = renderer.getDrawingBufferSize(new THREE.Vector2()).multiplyScalar(BLUR_SCALE).floor();
  if (!blurTargets || blurTargets.sub.width !== size.x || blurTargets.sub.height !== size.y) {
    blurTargets?.sub.dispose();
    blurTargets?.sum.dispose();
    blurTargets = {
      sub: new THREE.WebGLRenderTarget(size.x, size.y, { samples: 2 }),
      sum: new THREE.WebGLRenderTarget(size.x, size.y),
    };
  }
  const k = Math.min(BLUR_MAX, Math.max(2, Math.ceil(Math.min(most, 2 * Math.PI) / BLUR_STEP)));
  const start = new Map(boxes.filter((b) => b.spin).map((b) => [b, b.spin.angle]));
  const m = blurQuad.material;
  Object.assign(m, KEEP_BRIGHTEST, { map: blurTargets.sub.texture });
  m.needsUpdate = true;
  for (let i = 0; i < k; i++) {
    for (const [b, a] of start) turnCell(b, a + (Math.min(b.spin.delta, 2 * Math.PI) * (i + 1)) / k); // each its own sweep
    renderer.setRenderTarget(blurTargets.sub);
    renderer.render(scene, camera); // with its background
    renderer.setRenderTarget(blurTargets.sum);
    if (i === 0) renderer.render(scene, camera); // the first angle starts the frame
    else {
      renderer.autoClear = false;
      renderer.render(blurScene, blurCamera);
      renderer.autoClear = true;
    }
  }
  for (const [b, a] of start) turnCell(b, a + b.spin.delta); // where each is at the end of the frame
  renderer.setRenderTarget(null);
  Object.assign(m, { blending: THREE.NoBlending, map: blurTargets.sum.texture });
  m.needsUpdate = true;
  renderer.render(blurScene, blurCamera);
}

// load a run into a box (replacing what it showed)
async function start(box, name) {
  try {
    const loaded = await loadRun(name);
    withBox(box, () => {
      if (run) clearRun();
      run = loaded;
      buildRun();
      if (box.restore) { // a saved layout: back to the moment and playback it was saved at
        time = Math.min(box.restore.time ?? time, loaded.manifest.frames - 1);
        playing = box.restore.playing ?? playing;
        backwards = box.restore.backwards ?? false;
        const lastFrame = loaded.manifest.frames - 1;
        rangeStart = Math.min(box.restore.rangeStart ?? 0, lastFrame);
        rangeEnd = Math.min(box.restore.rangeEnd ?? lastFrame, lastFrame);
        if (box.restore.edgesShown) edgesShown = box.restore.edgesShown;
        box.restore = null;
      }
    });
    box.runName = name;
    placeBoxes();
    if (box === selected) vectorSpace.loadFrom(loaded.manifest);
  } catch (err) {
    ui.message.textContent = `Could not load run "${name}": ${err.message}`;
  }
  wake(); // draw what just arrived
}

// a run built from the Vector space panel: refresh the run list and open it
const vectorSpace = new VectorSpacePanel(async (name) => {
  await loadRunList();
  await start(selected, name);
  saveLayout();
});

async function loadRunList() {
  const runs = await (await fetch("../runs/index.json")).json();
  runNames = runs;
  ui.run.replaceChildren(...runs.map((r) => new Option(r, r)));
  return runs;
}

async function init() {
  let runs = [];
  try {
    runs = await loadRunList();
  } catch {
    ui.message.textContent = "No runs found. Record one with: python -m sparc.run, or build one from the Vector space panel";
    return;
  }
  // where you left off last time: every box with its settings, moment, camera
  const session = loadSession();
  if (session) {
    restoring = true;
    try {
      await applyLayout(session);
      return;
    } finally {
      restoring = false;
    }
  }
  const requested = new URLSearchParams(location.search).get("run");
  const fallback = runs.includes(requested) ? requested : runs[0];
  // the boxes from last time (or one box with the requested run)
  const saved = loadLayout();
  const layout = saved?.length ? saved : [{ row: 0, col: 0, run: fallback }];
  for (const b of layout) addBox(b.row, b.col, runs.includes(b.run) ? b.run : fallback, false, b.level ?? 0);
  select(boxes[0]);
  await Promise.all(boxes.map((box) => start(box, box.runName)));
  select(selected);
  setFocus(false); // open on the whole space; click a box to go in
  frameAll();
}

init();
loop();
