// Collision physics and rewiring in the viewer: a flash where two nodes hit; new connections (grown by
// active neurons or made by a collision) glow white for a while after they appear; pruned connections
// flash red and fade out.

import * as THREE from "three";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { P } from "./palette.js";

const FLASH_FRAMES = 8; // a flash grows and fades over this many frames
const NEW_LINK_FRAMES = 30; // a new connection stays highlighted this long (1 s at 1x; was 90, the owner found it too slow)
const MAX_FLASHES = 4000;
const FLASH_COLOR = new THREE.Color(P.flash);
const NEW_FLASH_COLOR = new THREE.Color(P.flash); // a hit that created a connection
const NEW_LINK_COLOR = new THREE.Color(P.newLink); // a new connection: bright ...
const NEW_LINK_FADED = new THREE.Color(P.newLinkFaded); // ... fading as it ages
const PRUNED_FRAMES = 30; // a pruned connection fades out over this many frames
const PRUNED_COLOR = new THREE.Color(P.prunedLink);
const ROW = 8; // collisions.bin columns: abs time, time in frame, i, j, x, y, z, new connection

export class PhysicsEvents {
  constructor(scene, run, radius) {
    this.scene = scene;
    this.run = run;
    this.radius = radius;
    const m = run.manifest;

    this.born = run.edgeBorn; // first frame each connection exists
    this.died = run.edgeDied; // frame it was pruned, or -1

    this.rows = run.collisions ?? new Float32Array(0);
    this.count = this.rows.length / ROW;
    this.madeSoFar = new Uint32Array(this.count + 1); // connections made by collisions, cumulative
    for (let c = 0; c < this.count; c++) this.madeSoFar[c + 1] = this.madeSoFar[c] + (this.rows[c * ROW + 7] ? 1 : 0);

    this.material = new LineMaterial({ vertexColors: true, linewidth: 3, transparent: true, depthTest: false });
    this.material.resolution.set(window.innerWidth, window.innerHeight);
    this.newLinks = new LineSegments2(new LineSegmentsGeometry(), this.material);
    this.newLinks.renderOrder = 9;
    this.newLinks.frustumCulled = false;

    this.flashes = new THREE.InstancedMesh(
      new THREE.SphereGeometry(1, 14, 10),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
      MAX_FLASHES,
    );
    this.flashes.setColorAt(0, FLASH_COLOR);
    this.flashes.frustumCulled = false;
    this.flashes.count = 0;
    scene.add(this.newLinks, this.flashes);
    this.matrix = new THREE.Matrix4();
    this.color = new THREE.Color();
  }

  // index of the first collision later than time t (collisions are stored in time order)
  after(t) {
    let lo = 0, hi = this.count;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.rows[mid * ROW] <= t) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  // counts for the readout at playback time t (frame f)
  stats(t, f) {
    const soFar = this.after(t);
    const thisFrame = soFar - this.after(f - 1);
    const newLinks = this.madeSoFar[soFar];
    return { soFar, thisFrame, newLinks };
  }

  setResolution(width, height) {
    this.material.resolution.set(width, height);
  }

  update(current, t, f, showNew, showPruned, showFlashes, shown) {
    // rewiring (each part switched on its own): new connections bright white when they appear, fading
    // over NEW_LINK_FRAMES; pruned ones red, fading out over PRUNED_FRAMES
    this.newLinks.visible = showNew || showPruned;
    if (showNew || showPruned) {
      const edges = this.run.edges;
      const positions = [];
      const colors = [];
      for (let k = 0; k < this.born.length; k++) {
        const died = this.died[k];
        const age = f - this.born[k];
        const sincePruned = died >= 0 ? f - died : -1;
        const fresh = showNew && this.born[k] > 0 && age >= 0 && age < NEW_LINK_FRAMES && (died < 0 || f < died);
        const fading = showPruned && sincePruned >= 0 && sincePruned < PRUNED_FRAMES;
        if (!fresh && !fading) continue;
        const a = edges[k * 2], b = edges[k * 2 + 1];
        if (shown && !(shown[a] && shown[b])) continue;
        positions.push(current[a * 3], current[a * 3 + 1], current[a * 3 + 2], current[b * 3], current[b * 3 + 1], current[b * 3 + 2]);
        if (fading) this.color.copy(PRUNED_COLOR).multiplyScalar(1 - sincePruned / PRUNED_FRAMES);
        else this.color.copy(NEW_LINK_COLOR).lerp(NEW_LINK_FADED, age / NEW_LINK_FRAMES);
        colors.push(this.color.r, this.color.g, this.color.b, this.color.r, this.color.g, this.color.b);
      }
      this.newLinks.geometry.dispose();
      this.newLinks.geometry = new LineSegmentsGeometry()
        .setPositions(new Float32Array(positions))
        .setColors(new Float32Array(colors));
      this.newLinks.visible = positions.length > 0;
    }

    // flashes: a sphere at each recent contact point, growing and fading out
    this.flashes.visible = showFlashes;
    if (!showFlashes) return;
    const start = this.after(t - FLASH_FRAMES);
    const end = this.after(t);
    let drawn = 0;
    for (let c = start; c < end && drawn < MAX_FLASHES; c++) {
      const row = c * ROW;
      const i = this.rows[row + 2], j = this.rows[row + 3];
      if (shown && !(shown[i] && shown[j])) continue;
      const age = (t - this.rows[row]) / FLASH_FRAMES; // 0 just hit .. 1 gone
      const size = this.radius * (0.5 + 1.5 * age);
      this.matrix.makeScale(size, size, size).setPosition(this.rows[row + 4], this.rows[row + 5], this.rows[row + 6]);
      this.flashes.setMatrixAt(drawn, this.matrix);
      this.color.copy(this.rows[row + 7] ? NEW_FLASH_COLOR : FLASH_COLOR).multiplyScalar((1 - age) * 0.8);
      this.flashes.setColorAt(drawn, this.color);
      drawn++;
    }
    this.flashes.count = drawn;
    this.flashes.instanceMatrix.needsUpdate = true;
    if (this.flashes.instanceColor) this.flashes.instanceColor.needsUpdate = true;
  }

  dispose() {
    this.scene.remove(this.newLinks, this.flashes);
    this.newLinks.geometry.dispose();
    this.material.dispose();
    this.flashes.geometry.dispose();
    this.flashes.material.dispose();
  }
}
