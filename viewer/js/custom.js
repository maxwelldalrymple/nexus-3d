// Custom connections, ported from gather_connector_positions in the original code.
// A group of node names becomes lines, depending on how many names it has:
//   1 name   -> every real connection of that node (to and from it)
//   2 names  -> a line between the pair, connected in the network or not, with its distance
//   3+ names -> a line between every pair, drawing the shape they make
// Each group has its own colour. Lines can instead show whether the nodes are moving apart
// (red) or closer together (blue), like the original color_shift setting.
// The same groups can also pick which nodes are visible ("show" mode): only the lines, only the
// picked nodes (everything else hidden), or both. For a single name, "its nodes" are the node
// plus every node it connects to.

import * as THREE from "three";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { TextSprite } from "./labels.js";
import { P } from "./palette.js";

export const GROUP_COLORS = P.groups;
const APART = new THREE.Color(P.apart);
const CLOSER = new THREE.Color(P.closer);
const DYNAMIC_SCALE = 2; // movement per frame (space units) that gives the full red/blue shift
const MAX_DISTANCE_LABELS = 60;

export function groupKind(size) {
  if (size === 0) return "empty";
  if (size === 1) return "node";
  if (size === 2) return "pair";
  return "shape";
}

export class CustomConnections {
  constructor(scene, run, labelHeight) {
    this.scene = scene;
    this.run = run;
    this.labelHeight = labelHeight;
    this.indexOf = new Map(run.manifest.node_ids.map((id, i) => [id, i]));
    this.neighbourCache = new Map();
    this.pairs = []; // { a, b, group, distanceLabel }
    this.colourMode = "off"; // "off" | "strict" | "dynamic"
    this.showMode = "both"; // "lines" | "nodes" | "both"
    this.showDistances = true;
    this.focusNodes = new Set(); // every node the groups pick

    this.material = new LineMaterial({
      linewidth: 3, vertexColors: true, depthTest: false, transparent: true,
    });
    this.material.resolution.set(window.innerWidth, window.innerHeight);
    this.lines = new LineSegments2(new LineSegmentsGeometry(), this.material);
    this.lines.renderOrder = 10; // drawn on top of everything so the picked lines stand out
    this.lines.frustumCulled = false;
    this.distanceLabels = new THREE.Group();
    scene.add(this.lines, this.distanceLabels);
  }

  // all nodes linked to node i by a real connection, in either direction
  neighbours(i) {
    if (!this.neighbourCache.has(i)) {
      const { edges } = this.run;
      const found = new Map(); // other node -> every connection joining them (they can be pruned and regrown)
      for (let k = 0; k < edges.length; k += 2) {
        const other = edges[k] === i ? edges[k + 1] : edges[k + 1] === i ? edges[k] : -1;
        if (other >= 0) found.set(other, [...(found.get(other) ?? []), k / 2]);
      }
      this.neighbourCache.set(i, [...found]);
    }
    return this.neighbourCache.get(i);
  }

  // groups: arrays of node names (unknown names are skipped); colors: one CSS colour per group
  setGroups(groups, colors = []) {
    this.groupColors = groups.map((_, g) => colors[g] ?? GROUP_COLORS[g % GROUP_COLORS.length]);
    for (const p of this.pairs) p.distanceLabel?.dispose();
    this.distanceLabels.clear();
    this.pairs = [];
    this.focusNodes = new Set();

    groups.forEach((names, g) => {
      const nodes = names.map((id) => this.indexOf.get(id)).filter((i) => i !== undefined);
      for (const i of nodes) this.focusNodes.add(i);
      if (nodes.length === 1) {
        for (const [other, edgeList] of this.neighbours(nodes[0])) {
          this.pairs.push({ a: nodes[0], b: other, group: g, edges: edgeList });
          this.focusNodes.add(other);
        }
      } else {
        for (let i = 0; i < nodes.length; i++) {
          for (let j = i + 1; j < nodes.length; j++) {
            this.pairs.push({ a: nodes[i], b: nodes[j], group: g, measured: true });
          }
        }
      }
    });

    // distances only for pairs and shapes (a single node can have hundreds of lines)
    for (const p of this.pairs.filter((p) => p.measured).slice(0, MAX_DISTANCE_LABELS)) {
      p.distanceLabel = new TextSprite("", this.labelHeight * 1.4, this.groupColors[p.group]);
      this.distanceLabels.add(p.distanceLabel);
    }
  }

  // the set of nodes to keep visible, or null when every node should show
  visibleNodes() {
    return this.showMode !== "lines" && this.focusNodes.size > 0 ? this.focusNodes : null;
  }

  setResolution(width, height) {
    this.material.resolution.set(width, height);
  }

  // current: interpolated positions; frame: the recorded frame they start from;
  // shown: per-node 1/0 for nodes that are drawn (lines to hidden nodes are skipped), or null for all;
  // isAlive(edge): whether a connection exists at this frame (connections grow and are pruned)
  update(current, frame, shown, isAlive = null) {
    const drawn = (p) => (!shown || (shown[p.a] && shown[p.b])) && (!p.edges || !isAlive || p.edges.some(isAlive));
    const pairs = this.pairs.filter(drawn);
    for (const p of this.pairs) if (p.distanceLabel) p.distanceLabel.visible = drawn(p);
    const count = pairs.length;
    const drawLines = count > 0 && this.showMode !== "nodes";
    this.lines.visible = drawLines;
    this.distanceLabels.visible = drawLines && this.showDistances;
    if (!drawLines) return;

    const n = this.run.manifest.nodes;
    const prev = this.run.positions.subarray(Math.max(frame - 1, 0) * n * 3, Math.max(frame, 1) * n * 3);
    const now = this.run.positions.subarray(frame * n * 3, (frame + 1) * n * 3);
    const positions = new Float32Array(count * 6);
    const colors = new Float32Array(count * 6);
    const c = new THREE.Color();

    pairs.forEach((p, k) => {
      const a = p.a * 3;
      const b = p.b * 3;
      positions.set([current[a], current[a + 1], current[a + 2], current[b], current[b + 1], current[b + 2]], k * 6);

      c.set(this.groupColors[p.group]);
      if (this.colourMode !== "off") {
        const change = dist(now, a, b) - dist(prev, a, b); // > 0 moving apart, < 0 closer
        if (change !== 0) {
          const target = change > 0 ? APART : CLOSER;
          c.lerp(target, this.colourMode === "strict" ? 1 : Math.min(Math.abs(change) / DYNAMIC_SCALE, 1));
        }
      }
      colors.set([c.r, c.g, c.b, c.r, c.g, c.b], k * 6);

      if (p.distanceLabel && this.showDistances) {
        const d = dist(now, a, b); // the recorded distance: the view may be stretched
        p.distanceLabel.setText(String(Math.round(d)));
        p.distanceLabel.position.set(
          (current[a] + current[b]) / 2,
          (current[a + 1] + current[b + 1]) / 2 + this.labelHeight * 0.6,
          (current[a + 2] + current[b + 2]) / 2,
        );
      }
    });

    this.lines.geometry.dispose();
    this.lines.geometry = new LineSegmentsGeometry().setPositions(positions).setColors(colors);
  }

  dispose() {
    for (const p of this.pairs) p.distanceLabel?.dispose();
    this.scene.remove(this.lines, this.distanceLabels);
    this.lines.geometry.dispose();
    this.material.dispose();
  }
}

function dist(arr, a, b) {
  const dx = arr[a] - arr[b];
  const dy = arr[a + 1] - arr[b + 1];
  const dz = arr[a + 2] - arr[b + 2];
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}
