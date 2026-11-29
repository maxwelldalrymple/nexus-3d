// Resultant vector arrows: one arrow per node, pointing where the node is being pulled.
// Arrow length: relative (the default) to the strongest resultant in the frame, so the longest arrow is the
// node with the strongest pull right now; or absolute, against one reference for the whole run (`reference`).
// Arrow colour is how fast the node is actually moving this frame (its pull divided by its mass),
// along a slow -> fast colour scheme (SPEED_SCHEMES; picked in the viewer). Fast arrows also get
// bigger heads, so speed reads from size as well as colour. Speeds can differ by 100x, so both use a
// log scale between this frame's slowest and fastest moving node.

import * as THREE from "three";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";

// colour stops from slowest to fastest; all avoid the red and blue used for nodes
export const SPEED_SCHEMES = {
  viridis: { name: "Indigo → green → yellow", stops: ["#3e4a89", "#26828e", "#35b779", "#fde725"] },
  plasma: { name: "Purple → orange → yellow", stops: ["#5c01a6", "#cc4778", "#f89540", "#f0f921"] },
  tealGold: { name: "Teal → gold", stops: ["#0e6e68", "#5fb39a", "#ffd700"] },
  ice: { name: "Dark teal → white", stops: ["#13474f", "#4fb3bf", "#ffffff"] },
  greyWhite: { name: "Grey → white", stops: ["#4a4a4a", "#ffffff"] },
};
export const DEFAULT_SCHEME = "viridis";
const HEAD_MIN = 0.6; // arrowhead size for the slowest node ...
const HEAD_MAX = 1.8; // ... and the fastest
const UP = new THREE.Vector3(0, 1, 0);

// colour at t (0 slowest .. 1 fastest) along a scheme's stops
function schemeColor(stops, t, out) {
  const pos = Math.min(Math.max(t, 0), 1) * (stops.length - 1);
  const i = Math.min(Math.floor(pos), stops.length - 2);
  return out.copy(stops[i]).lerp(stops[i + 1], pos - i);
}

export class ResultantArrows {
  // pinned: per-node 1/0, nodes that never move get no arrow
  constructor(scene, nodeCount, radius, maxLength, pinned) {
    this.pinned = pinned;
    this.scene = scene;
    this.n = nodeCount;
    this.radius = radius;
    this.maxLength = maxLength;

    this.material = new LineMaterial({ vertexColors: true, linewidth: 2, transparent: true, opacity: 0.95 });
    this.material.resolution.set(window.innerWidth, window.innerHeight);
    this.shafts = new LineSegments2(new LineSegmentsGeometry(), this.material);
    this.shafts.frustumCulled = false;

    const cone = new THREE.ConeGeometry(radius * 0.7, radius * 2, 10);
    cone.translate(0, -radius, 0); // tip at the origin, so placing it at the arrow's end is exact
    this.heads = new THREE.InstancedMesh(cone, new THREE.MeshBasicMaterial({ color: 0xffffff }), nodeCount);
    this.heads.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.heads.setColorAt(0, new THREE.Color()); // creates the per-arrow colour buffer
    this.heads.frustumCulled = false;

    this.group = new THREE.Group();
    this.group.add(this.shafts, this.heads);
    scene.add(this.group);
    this.matrix = new THREE.Matrix4();
    this.quat = new THREE.Quaternion();
    this.dir = new THREE.Vector3();
    this.color = new THREE.Color();
    this.hidden = new THREE.Matrix4().makeScale(0, 0, 0);
    this.headScale = new THREE.Vector3();
    this.setScheme(DEFAULT_SCHEME);
  }

  setScheme(key) {
    const scheme = SPEED_SCHEMES[key] ?? SPEED_SCHEMES[DEFAULT_SCHEME];
    this.stops = scheme.stops.map((c) => new THREE.Color(c));
  }

  set visible(v) { this.group.visible = v; }
  get visible() { return this.group.visible; }

  setResolution(width, height) {
    this.material.resolution.set(width, height);
  }

  // current: interpolated positions (N*3); resultant: this frame's resultants (N*3);
  // speed: how far each node moves this frame (N); shown: per-node 1/0 for drawn nodes, or null for all
  // reference: absolute mode's scale (a force that gets the longest arrow), or null for relative to this frame
  update(current, resultant, speed, shown, reference = null) {
    const n = this.n;
    const draws = (i) => !this.pinned[i] && (!shown || shown[i]);
    let maxMag = 1e-9;
    let minSpeed = Infinity;
    let maxSpeed = 0;
    for (let i = 0; i < n; i++) {
      if (this.pinned[i]) continue;
      const x = resultant[i * 3], y = resultant[i * 3 + 1], z = resultant[i * 3 + 2];
      maxMag = Math.max(maxMag, Math.sqrt(x * x + y * y + z * z));
      if (draws(i) && speed[i] > 0) {
        minSpeed = Math.min(minSpeed, speed[i]);
        maxSpeed = Math.max(maxSpeed, speed[i]);
      }
    }
    const logMin = Math.log(minSpeed);
    const logRange = Math.log(maxSpeed) - logMin;

    const segments = [];
    const colors = [];
    for (let i = 0; i < n; i++) {
      const x = resultant[i * 3], y = resultant[i * 3 + 1], z = resultant[i * 3 + 2];
      const mag = Math.sqrt(x * x + y * y + z * z);
      if (mag === 0 || !draws(i)) {
        this.heads.setMatrixAt(i, this.hidden);
        continue;
      }
      // 0 = slowest .. 1 = fastest; all the same speed -> halfway
      const t = logRange > 1e-9 && speed[i] > 0 ? (Math.log(speed[i]) - logMin) / logRange : 0.5;
      schemeColor(this.stops, t, this.color);

      // start at the node's surface so the arrow doesn't hide inside the sphere
      const length = this.radius * 2.5 + this.maxLength * Math.min(mag / (reference ?? maxMag), 1);
      this.dir.set(x / mag, y / mag, z / mag);
      const sx = current[i * 3] + this.dir.x * this.radius;
      const sy = current[i * 3 + 1] + this.dir.y * this.radius;
      const sz = current[i * 3 + 2] + this.dir.z * this.radius;
      const ex = current[i * 3] + this.dir.x * length;
      const ey = current[i * 3 + 1] + this.dir.y * length;
      const ez = current[i * 3 + 2] + this.dir.z * length;
      segments.push(sx, sy, sz, ex, ey, ez);
      colors.push(this.color.r, this.color.g, this.color.b, this.color.r, this.color.g, this.color.b);
      this.quat.setFromUnitVectors(UP, this.dir);
      const head = HEAD_MIN + (HEAD_MAX - HEAD_MIN) * t;
      this.matrix.compose(new THREE.Vector3(ex, ey, ez), this.quat, this.headScale.set(head, head, head));
      this.heads.setMatrixAt(i, this.matrix);
      this.heads.setColorAt(i, this.color);
    }
    this.heads.instanceMatrix.needsUpdate = true;
    this.heads.instanceColor.needsUpdate = true;
    this.shafts.geometry.dispose();
    this.shafts.geometry = new LineSegmentsGeometry()
      .setPositions(new Float32Array(segments))
      .setColors(new Float32Array(colors));
  }

  dispose() {
    this.scene.remove(this.group);
    this.shafts.geometry.dispose();
    this.material.dispose();
    this.heads.geometry.dispose();
    this.heads.material.dispose();
  }
}
