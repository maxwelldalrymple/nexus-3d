// The axis gizmo in the corner, like Blender's: three coloured axes that turn with the camera. Click a ball to
// look straight along that axis (X, Y, Z or the opposite side); drag anywhere on it to turn the view around
// what you're looking at, freely about every axis (over the top too, never flipping). Double-click a ball to set the
// selected cell spinning about that axis (the cell turns, the camera stays put; every cell spins on its own); a
// power bar across the top sets how fast. The spinning itself lives in main.js (onSpin, onSpeed, onStop, onReset).

import * as THREE from "three";

const SIZE = 96; // css px
const AXES = [
  { dir: new THREE.Vector3(1, 0, 0), color: "#ff5c6c", label: "X" },
  { dir: new THREE.Vector3(0, 1, 0), color: "#7bd37b", label: "Y" },
  { dir: new THREE.Vector3(0, 0, 1), color: "#5c9dff", label: "Z" },
];
const DRAG_SPEED = 0.012; // radians per px
// spin speed: the power bar is logarithmic, from barely moving (one turn in about 50 minutes) to 10,000 turns a second,
// where every frame blends a whole turn and the cell reads as one solid shape (the viewer blends the in-between angles
// of each frame, see renderSpin in main.js); all the way left stops it
const MIN_SPIN = 0.002, MAX_SPIN = 10000 * 2 * Math.PI; // radians per second
const BAR_STEPS = 1000;
const DOUBLE_CLICK_MS = 260; // a click waits this long to see whether a second one makes it a double-click
export const spinOf = (v) => (v <= 0 ? 0 : MIN_SPIN * (MAX_SPIN / MIN_SPIN) ** (v / BAR_STEPS));
export const SPIN_START = 400; // the bar's starting point: about 19 turns a minute

export class AxisGizmo {
  // camera, controls (OrbitControls), lookAlong(direction): glide the camera to view from that direction
  constructor(camera, controls, lookAlong) {
    this.camera = camera;
    this.controls = controls;
    this.lookAlong = lookAlong;
    this.canvas = document.createElement("canvas");
    this.canvas.id = "axis-gizmo";
    this.canvas.dataset.tip = "Click X, Y or Z to look straight along that axis (the plain balls: from the other side). Drag to turn the view. Double-click a ball to spin the selected cell about that axis (each cell spins on its own), or anywhere else on it to spin it about the screen's vertical; double-click again to stop.";
    this.wrap = document.createElement("div");
    this.wrap.id = "axis-gizmo-wrap";
    // the power bar: long, across the top of the view, so the speed can be set finely from crawl to blur
    this.bar = document.createElement("div");
    this.bar.id = "spin-bar";
    this.bar.hidden = true;
    this.power = document.createElement("input");
    this.power.type = "range";
    this.power.min = "0";
    this.power.max = String(BAR_STEPS);
    this.power.value = String(SPIN_START);
    this.power.setAttribute("aria-label", "Spin speed");
    this.power.dataset.tip = "The selected cell's spin speed, from almost still (left) to a solid blur (right); all the way left stops it.";
    this.speedLabel = document.createElement("span");
    this.power.addEventListener("input", () => {
      if (Number(this.power.value) === 0) return this.onStop?.();
      this.onSpeed?.(Number(this.power.value));
      this.showSpeed();
    });
    const stop = document.createElement("button");
    stop.textContent = "Stop";
    stop.dataset.tip = "Stop this cell where it is.";
    stop.addEventListener("click", () => this.onStop?.());
    const reset = document.createElement("button");
    reset.textContent = "Straighten";
    reset.dataset.tip = "Stop and turn this cell back to how it started.";
    reset.addEventListener("click", () => this.onReset?.());
    this.axisLabel = document.createElement("b");
    this.bar.append(this.axisLabel, this.power, this.speedLabel, stop, reset);
    this.wrap.append(this.canvas);
    document.body.append(this.wrap, this.bar);
    this.spinning = false; // the selected cell's (main.js shows it with showSpin)
    // double-click a ball: spin the selected cell about that axis (a plain ring: the other way round); elsewhere on
    // it: about the screen's vertical. Double-clicking elsewhere while it spins (or Stop) stops it
    this.canvas.addEventListener("dblclick", (ev) => {
      clearTimeout(this.clickTimer); // a double-click: the view doesn't swing first
      this.clickTimer = null;
      const ball = this.clickBall ?? this.ballAt(ev); // the ball under the FIRST click, before anything moved
      this.clickBall = null;
      if (this.spinning && !ball) return this.onStop?.();
      const axis = ball
        ? { dir: ball.dir.clone(), name: (ball.positive ? "" : "−") + AXES.find((a) => Math.abs(a.dir.dot(ball.dir)) > 0.5).label }
        : { dir: new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion), name: "the screen's vertical" };
      this.onSpin?.(axis, Number(this.power.value) || SPIN_START);
    });
    this.balls = [];
    this.hover = null;
    this.dragged = false;

    this.canvas.addEventListener("pointerdown", (ev) => {
      this.canvas.setPointerCapture(ev.pointerId);
      this.drag = { x: ev.clientX, y: ev.clientY };
      this.dragged = false;
    });
    this.canvas.addEventListener("pointermove", (ev) => {
      if (this.drag) {
        const dx = ev.clientX - this.drag.x, dy = ev.clientY - this.drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 2) this.dragged = true;
        if (this.dragged) this.orbit(dx, dy);
        this.drag = { x: ev.clientX, y: ev.clientY };
      } else {
        this.hover = this.ballAt(ev);
      }
    });
    // a click swings the view, but only once it's clear it isn't the first half of a double-click (which spins
    // instead); remember which ball it was on, so the double-click uses that one even if the view moved
    this.canvas.addEventListener("pointerup", (ev) => {
      const ball = !this.dragged && this.ballAt(ev);
      this.drag = null;
      if (!ball) return;
      if (this.clickTimer && this.clickBall) return; // second click of a double-click: dblclick handles it
      this.clickBall = ball;
      this.clickTimer = setTimeout(() => {
        this.clickTimer = null;
        this.clickBall = null;
        this.lookAlong(ball.dir.clone());
      }, DOUBLE_CLICK_MS);
    });
    this.canvas.addEventListener("pointerleave", () => { this.hover = null; });
  }

  // turn the view around the point it looks at, as if rolling a ball: sideways drag turns about the screen's
  // vertical, up/down about its horizontal; the camera's up turns with it, so it can go over the top without flipping
  orbit(dx, dy) {
    this.turn(new THREE.Vector3(0, 1, 0), -dx * DRAG_SPEED);
    this.turn(new THREE.Vector3(1, 0, 0), -dy * DRAG_SPEED);
    this.controls.update();
  }

  // rotate the camera around the target by `angle` about `screenAxis` (in screen terms: x right, y up)
  turn(screenAxis, angle) {
    const target = this.controls.target;
    const axis = screenAxis.clone().applyQuaternion(this.camera.quaternion).normalize();
    const q = new THREE.Quaternion().setFromAxisAngle(axis, angle);
    this.camera.position.sub(target).applyQuaternion(q).add(target);
    this.camera.up.applyQuaternion(q);
    this.camera.lookAt(target);
  }

  // show the selected cell's spin in the bar ({ name, power } or null when it isn't spinning)
  showSpin(spin) {
    this.spinning = !!spin;
    this.bar.hidden = !spin;
    if (!spin) return;
    this.axisLabel.textContent = `Spin about ${spin.name}`;
    this.power.value = String(spin.power);
    this.showSpeed();
  }

  showSpeed() {
    const rpm = (spinOf(Number(this.power.value)) / (2 * Math.PI)) * 60; // turns per minute
    this.speedLabel.textContent = rpm >= 60 ? `${Number((rpm / 60).toPrecision(3)).toLocaleString()} turns/s` : rpm >= 1 ? `${rpm.toFixed(1)} turns/min`
      : rpm > 0 ? `1 turn / ${Math.round(1 / rpm)} min` : "stopped";
  }


  ballAt(ev) {
    const r = this.canvas.getBoundingClientRect();
    const x = ev.clientX - r.left, y = ev.clientY - r.top;
    let best = null;
    for (const b of this.balls) { // front-most first
      if (Math.hypot(x - b.x, y - b.y) <= b.r + 2 && (!best || b.z > best.z)) best = b;
    }
    return best;
  }

  // redraw for the camera's current orientation (every frame)
  update() {
    const ratio = window.devicePixelRatio || 1;
    if (this.canvas.width !== SIZE * ratio) {
      this.canvas.width = this.canvas.height = SIZE * ratio;
      this.canvas.style.width = this.canvas.style.height = `${SIZE}px`;
    }
    const ctx = this.canvas.getContext("2d");
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, SIZE, SIZE);
    const c = SIZE / 2, len = SIZE / 2 - 14;
    ctx.fillStyle = this.drag || this.hover ? "rgba(255, 255, 255, 0.08)" : "rgba(255, 255, 255, 0.03)";
    ctx.beginPath();
    ctx.arc(c, c, SIZE / 2 - 1, 0, Math.PI * 2);
    ctx.fill();

    // each axis in camera space: x right, y up, z toward the viewer
    const toView = this.camera.quaternion.clone().invert();
    this.balls = [];
    for (const a of AXES) {
      for (const sign of [1, -1]) {
        const v = a.dir.clone().multiplyScalar(sign).applyQuaternion(toView);
        this.balls.push({ dir: a.dir.clone().multiplyScalar(sign), x: c + v.x * len, y: c - v.y * len, z: v.z,
          r: sign > 0 ? 9 : 6, color: a.color, label: sign > 0 ? a.label : "", positive: sign > 0 });
      }
    }
    this.balls.sort((p, q) => p.z - q.z); // far ones first, so near ones draw on top
    for (const b of this.balls) {
      if (b.positive) {
        ctx.strokeStyle = b.color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(c, c);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      ctx.globalAlpha = b.z < -0.2 ? 0.55 : 1; // pointing away: dimmer
      ctx.fillStyle = b.positive ? b.color : "rgba(0, 0, 0, 0)";
      ctx.strokeStyle = b.color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r + (this.hover === b ? 1.5 : 0), 0, Math.PI * 2);
      if (b.positive) ctx.fill();
      else {
        ctx.fillStyle = "rgba(20, 24, 32, 0.9)";
        ctx.fill();
        ctx.stroke();
      }
      if (b.label) {
        ctx.fillStyle = "#0b0d12";
        ctx.font = "bold 10px -apple-system, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(b.label, b.x, b.y + 0.5);
      }
      ctx.globalAlpha = 1;
    }
  }
}
