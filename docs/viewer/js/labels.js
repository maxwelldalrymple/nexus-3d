// Text sprites that always face the camera. Used for node names and custom-connection distances.

import * as THREE from "three";
import { P } from "./palette.js";

const FONT_PX = 48;
const FONT = `600 ${FONT_PX}px -apple-system, BlinkMacSystemFont, sans-serif`;

export class TextSprite extends THREE.Sprite {
  // height in world units; the width follows the text
  constructor(text, height, color = P.text) {
    const canvas = document.createElement("canvas");
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    super(new THREE.SpriteMaterial({ map: texture, depthWrite: false }));
    this.canvas = canvas;
    this.textHeight = height;
    this.color = color;
    this.text = null;
    this.setText(text);
  }

  setText(text) {
    if (text === this.text) return;
    this.text = text;
    this.name = text;
    const ctx = this.canvas.getContext("2d");
    ctx.font = FONT;
    this.canvas.width = Math.ceil(ctx.measureText(text).width) + 16;
    this.canvas.height = FONT_PX + 16;
    ctx.font = FONT; // resizing the canvas resets the context
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineWidth = 8;
    ctx.strokeStyle = P.outline; // outline keeps text readable over lines
    ctx.strokeText(text, this.canvas.width / 2, this.canvas.height / 2);
    ctx.fillStyle = this.color;
    ctx.fillText(text, this.canvas.width / 2, this.canvas.height / 2);
    this.material.map.dispose(); // canvas size may have changed, so upload a fresh texture
    this.material.map = new THREE.CanvasTexture(this.canvas);
    this.material.map.colorSpace = THREE.SRGBColorSpace;
    this.scale.set((this.textHeight * this.canvas.width) / this.canvas.height, this.textHeight, 1);
  }

  dispose() {
    this.material.map.dispose();
    this.material.dispose();
  }
}
