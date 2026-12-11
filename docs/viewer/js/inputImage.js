// The input image (a digit, piece of clothing, CT scan, ... depending on the data set), flat on the left wall opposite the output row, beside the first
// exposed layer. Drawn as a grid of cells, one cell per pixel (28 x 28 for MNIST), each cell the
// pixel's brightness. The grid fills the whole left wall of the box. Runs that learn the whole data set
// have one image per frame (info.per_frame): showFrame() swaps the picture and its caption.

import * as THREE from "three";
import { TextSprite } from "./labels.js";
import { P } from "./palette.js";

const GRID_COLOR = P.imageGrid;
const INK = new THREE.Color(P.imageInk);
const PAPER = new THREE.Color(P.imagePaper);
const IMAGE_OPACITY = 0.2;

export class InputImage {
  // pixels: Uint8Array rows*cols (row by row from the top left), or frames*rows*cols when per_frame;
  // info: manifest "input_image";
  // area: { yMin, yMax, zMin, zMax } in world units; labelHeight: text size for the caption
  constructor(scene, pixels, info, area, labelHeight, classes) {
    this.classes = classes;
    this.scene = scene;
    const { rows, cols } = info;
    const width = area.zMax - area.zMin; // along z (left to right on screen)
    const height = area.yMax - area.yMin; // along y (up)

    // the image itself: a tiny canvas with one canvas pixel per image pixel, shown unsmoothed
    this.pixels = pixels;
    this.info = info;
    this.canvas = document.createElement("canvas");
    this.canvas.width = cols;
    this.canvas.height = rows;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.magFilter = THREE.NearestFilter;
    this.texture.minFilter = THREE.NearestFilter;
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.shown = -1;
    this.paint(0);

    const plane = new THREE.Mesh(
      new THREE.PlaneGeometry(width, height),
      // see-through, so nodes behind it stay visible even looking straight at the image
      new THREE.MeshBasicMaterial({
        map: this.texture, side: THREE.DoubleSide, transparent: true, opacity: IMAGE_OPACITY, depthWrite: false,
      }),
    );

    // cell borders: one line per row and column boundary
    const lines = [];
    for (let c = 0; c <= cols; c++) {
      const x = -width / 2 + (c * width) / cols;
      lines.push(x, -height / 2, 0.5, x, height / 2, 0.5);
    }
    for (let r = 0; r <= rows; r++) {
      const y = -height / 2 + (r * height) / rows;
      lines.push(-width / 2, y, 0.5, width / 2, y, 0.5);
    }
    const gridGeom = new THREE.BufferGeometry();
    gridGeom.setAttribute("position", new THREE.Float32BufferAttribute(lines, 3));
    const grid = new THREE.LineSegments(
      gridGeom,
      new THREE.LineBasicMaterial({ color: GRID_COLOR, transparent: true, opacity: IMAGE_OPACITY, depthWrite: false }),
    );

    const caption = new TextSprite(this.captionText(0), labelHeight * 1.6);
    caption.position.set(0, height / 2 + labelHeight * 1.6, 0);

    // the plane is built facing +z; turn it so it lies on the left wall (x = 0) with image columns
    // running along +z and image rows from the top down, readable from the default camera
    this.group = new THREE.Group();
    this.group.add(plane, grid, caption);
    this.group.rotation.y = Math.PI / 2;
    this.group.position.set(0, (area.yMin + area.yMax) / 2, (area.zMin + area.zMax) / 2);
    scene.add(this.group);
    this.parts = [plane, grid];
    this.caption = caption;
    this.size = { width, height, labelHeight };
  }

  // fill the box's left face as drawn (x, and its [lo, hi] along y and z): it follows the box when the box is fitted
  // to the nodes or stretched; the caption stays readable above it
  place(x, [yLo, yHi], [zLo, zHi]) {
    const { width, height, labelHeight } = this.size;
    const sy = (yHi - yLo) / height, sz = (zHi - zLo) / width;
    for (const p of this.parts) p.scale.set(sz, sy, 1); // the group is turned, so its x runs along the box's z
    this.group.position.set(x, (yLo + yHi) / 2, (zLo + zHi) / 2);
    this.caption.position.y = (height / 2) * sy + labelHeight * 1.6;
  }

  captionText(frame) {
    const label = this.info.per_frame ? this.info.labels[frame] : this.info.label;
    if (label == null) return "Input image";
    const { names, noun, digits } = this.classes;
    return digits ? `Input: digit ${label}` : `Input: ${names[label]} (${noun})`;
  }

  // draw image number `slot` (0 when there is only one) into the canvas
  paint(slot) {
    const { rows, cols } = this.info;
    const ctx = this.canvas.getContext("2d");
    const data = ctx.createImageData(cols, rows);
    const offset = slot * rows * cols;
    for (let i = 0; i < rows * cols; i++) {
      const c = PAPER.clone().lerp(INK, this.pixels[offset + i] / 255).getRGB({}, THREE.SRGBColorSpace); // screen colour
      data.data.set([c.r * 255, c.g * 255, c.b * 255, 255], i * 4); // blank pixels stay faintly visible
    }
    ctx.putImageData(data, 0, 0);
    this.texture.needsUpdate = true;
  }

  // per-frame runs: show this frame's image and caption
  showFrame(frame) {
    if (!this.info.per_frame || frame === this.shown) return;
    this.shown = frame;
    this.paint(frame);
    this.caption.setText(this.captionText(frame));
  }

  set visible(v) { this.group.visible = v; }

  dispose() {
    this.scene.remove(this.group);
    for (const p of this.parts) {
      p.geometry.dispose();
      p.material.dispose();
    }
    this.texture.dispose();
    this.caption.dispose();
  }
}
