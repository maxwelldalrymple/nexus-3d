// The right-hand dashboard: the network's answer, its probability for each answer, the usual training charts
// (loss, accuracy, confidence, gradient and weight size; training image vs held-out images), the
// connection count, each with a marker at the current frame, and a colour key listing only what's on screen.

import { P } from "./palette.js";
import { classesOf } from "./classes.js";

const el = (id) => document.getElementById(id);
const BAR = "#4b5262";
const GRID = "rgba(255, 255, 255, 0.06)";
const MARK = "rgba(255, 255, 255, 0.85)";
const RIGHT = "#3fd07a";

const ROLLING = 20; // frames averaged for the training accuracy
const log10 = (v) => (v == null ? null : Math.log10(Math.max(v, 1e-6)));
const pct = (v) => `${Math.round(v * 100)}%`;
const num = (v) => (v == null ? "–" : v >= 100 ? v.toFixed(0) : v >= 1 ? v.toFixed(2) : v.toFixed(3));
const tag = (color, text) => `<span style="color:${color}">${text}</span>`;

export class Dashboard {
  constructor() {
    this.probs = el("chart-probs");
    this.drawnFrame = -1;
    this.keySignature = "";
    new ResizeObserver(() => { this.drawnFrame = -1; }).observe(el("dashboard"));
  }

  load(run) {
    this.run = run;
    this.drawnFrame = -1;
    this.keySignature = "";
    this.classes = classesOf(run.manifest);
    const t = run.manifest.training;
    el("chart-probs").parentElement.hidden = !t;
    el("confusion-card").hidden = !t;
    if (!t) {
      el("result-digit").textContent = "–";
      el("result-detail").textContent = "";
      el("training-readout").textContent = "No learning in this run";
    }
    const v = t && t.validation;
    // the right answer at each frame: one label for the whole run, or one per frame (whole data set)
    const info = run.manifest.input_image;
    this.labelAt = (f) => (info?.per_frame ? info.labels[f] : t?.label);
    // every chart: one or two series over the run; held-out series only have values on the frames tested
    const charts = [];
    if (t) {
      // training accuracy: recorded over each frame's batches, or (older runs) the one image's right / wrong
      // averaged over the last few frames
      const right = t.probs.map((p, f) => (p.indexOf(Math.max(...p)) === this.labelAt(f) ? 1 : 0));
      const rolling = t.accuracy || right.map((_, i) => {
        const from = Math.max(0, i - ROLLING + 1);
        return right.slice(from, i + 1).reduce((a, b) => a + b, 0) / (i + 1 - from);
      });
      charts.push({
        id: "chart-loss", log: true,
        series: [{ values: t.loss, color: P.chartTrain, name: "train" },
          v && { values: v.loss, frames: v.frames, color: P.chartHeldOut, name: "held-out" }],
      });
      charts.push({
        id: "chart-accuracy", lo: 0, hi: 1, chance: 1 / this.classes.names.length, format: pct,
        series: [{ values: rolling, color: P.chartTrain, name: "train" },
          v && { values: v.accuracy, frames: v.frames, color: P.chartHeldOut, name: "held-out" }],
      });
      charts.push({
        id: "chart-confidence", lo: 0, hi: 1, format: pct,
        series: [{ values: t.confidence || t.probs.map((p, f) => p[this.labelAt(f)]), color: P.chartTrain }],
      });
      if (t.grad_norm) charts.push({ id: "chart-grad", log: true, series: [{ values: t.grad_norm, color: P.chartPlain }] });
      if (t.weight_norm) charts.push({ id: "chart-weights", series: [{ values: t.weight_norm, color: P.chartPlain }] });
    }
    charts.push({ id: "chart-edges", format: (n) => n.toLocaleString(), series: [{ values: run.manifest.edge_counts, color: P.chartPlain }] });
    const shown = new Set(charts.map((c) => c.id));
    for (const id of ["chart-loss", "chart-accuracy", "chart-confidence", "chart-grad", "chart-weights", "chart-edges"]) {
      el(id).parentElement.hidden = !shown.has(id);
    }
    for (const c of charts) {
      c.series = c.series.filter((s) => s && s.values);
      c.canvas = el(c.id);
      c.label = el(`${c.id}-value`);
      c.format ||= num;
    }
    this.charts = charts;
  }

  update(frame, view) {
    if (frame !== this.drawnFrame) {
      this.drawnFrame = frame;
      this.drawResult(frame);
      this.drawProbs(frame);
      this.drawConfusion(frame);
      for (const c of this.charts) this.drawChart(c, frame);
    }
    this.drawKey(view);
  }

  drawResult(f) {
    const t = this.run.manifest.training;
    if (!t) return;
    const p = t.probs[f];
    const pick = p.indexOf(Math.max(...p));
    const label = this.labelAt(f);
    const right = pick === label;
    const { names, digits } = this.classes;
    el("result-digit").textContent = names[pick];
    el("result-digit").classList.toggle("word", !digits);
    const detail = el("result-detail");
    detail.textContent = `${Math.round(p[pick] * 100)}% ${right ? "✓ correct" : `✗ (it's ${digits ? "a " : ""}${names[label]})`}`;
    detail.className = right ? "right" : "wrong";
    const d = t.dataset;
    el("training-readout").textContent = d
      ? `Epoch ${d.epoch[f].toFixed(2)} of ${d.epochs} · ${Math.round(d.epoch[f] * d.images).toLocaleString()} images seen`
      : `Loss ${t.loss[f].toFixed(3)}`;
  }

  // a canvas sized to its box, sharp on retina screens
  context(canvas) {
    const ratio = window.devicePixelRatio || 1;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight || Number(canvas.getAttribute("height"));
    if (canvas.width !== Math.round(w * ratio)) {
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return { ctx, w, h };
  }

  drawProbs(f) {
    const t = this.run.manifest.training;
    if (!t) return;
    const { ctx, w, h } = this.context(this.probs);
    const p = t.probs[f];
    const pick = p.indexOf(Math.max(...p));
    const { short } = this.classes;
    const slot = w / p.length; // one bar per answer: 10 for most data sets, 11 for the organ scans
    const base = h - 14;
    ctx.font = `${this.classes.digits ? 11 : 9}px -apple-system, sans-serif`;
    ctx.textAlign = "center";
    for (let d = 0; d < p.length; d++) {
      const x = d * slot + slot * 0.18;
      const bw = slot * 0.64;
      const bh = Math.max(1.5, p[d] * (base - 4));
      ctx.fillStyle = d === pick ? P.outputLit : BAR;
      ctx.fillRect(x, base - bh, bw, bh);
      if (d === this.labelAt(f)) {
        ctx.strokeStyle = RIGHT;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(x - 1.5, 1.5, bw + 3, base - 1.5);
      }
      ctx.fillStyle = d === pick ? P.text : "#7f8796";
      ctx.fillText(short[d], x + bw / 2, h - 2);
    }
  }

  // rows: the right answer; columns: the network's answer; each cell the share of its row. Held-out images at the
  // latest check up to frame f; runs from before 2026-11-03 saved none, so the training images shown up to f instead
  drawConfusion(f) {
    const t = this.run.manifest.training;
    if (!t) return;
    const k = t.probs[0].length;
    const v = t.validation;
    let counts = null;
    let note = "";
    if (v?.confusion) {
      let i = -1;
      for (let j = 0; j < v.frames.length; j++) if (v.frames[j] <= f) i = j;
      if (i >= 0) {
        counts = v.confusion[i];
        note = `${v.images[i].toLocaleString()} held-out images, checked at frame ${v.frames[i]}`;
      }
    }
    if (!counts) {
      counts = Array.from({ length: k }, () => new Array(k).fill(0));
      let seen = 0;
      for (let g = 0; g <= f; g++) {
        const p = t.probs[g];
        const label = this.labelAt(g);
        if (label == null) continue;
        counts[label][p.indexOf(Math.max(...p))]++;
        seen++;
      }
      note = `${seen.toLocaleString()} training images shown so far (this run saved no held-out matrix)`;
    }
    const total = counts.flat().reduce((a, b) => a + b, 0);
    const right = counts.reduce((a, row, r) => a + row[r], 0);
    el("confusion-value").textContent = total ? pct(right / total) : "–";
    el("confusion-note").textContent = note;

    const canvas = el("chart-confusion");
    const { short } = this.classes;
    const left = this.classes.digits ? 16 : 40;
    const top = this.classes.digits ? 14 : 36; // room for the tilted column names
    const cell = Math.max(8, (canvas.clientWidth - left - 2) / k);
    canvas.style.height = `${Math.ceil(top + cell * k + 2)}px`;
    const { ctx } = this.context(canvas);
    ctx.font = "9px -apple-system, sans-serif";
    for (let r = 0; r < k; r++) {
      const rowTotal = counts[r].reduce((a, b) => a + b, 0);
      for (let c = 0; c < k; c++) {
        const share = rowTotal ? counts[r][c] / rowTotal : 0;
        const x = left + c * cell, y = top + r * cell;
        ctx.fillStyle = r === c ? `rgba(63, 208, 122, ${0.08 + 0.9 * share})` // right: green
          : `rgba(255, 107, 107, ${share > 0 ? 0.08 + Math.min(1, share * 3) * 0.85 : 0.03})`; // mistakes: red
        ctx.fillRect(x + 0.5, y + 0.5, cell - 1, cell - 1);
        if (share >= 0.01 && cell >= 16) {
          ctx.fillStyle = share > 0.5 || (r !== c && share > 0.2) ? "#0b0d12" : "#c9cfda";
          ctx.textAlign = "center";
          ctx.fillText(String(Math.round(share * 100)), x + cell / 2, y + cell / 2 + 3);
        }
      }
      ctx.fillStyle = "#7f8796"; // row: the right answer
      ctx.textAlign = "right";
      ctx.fillText(short[r], left - 3, top + r * cell + cell / 2 + 3);
    }
    for (let c = 0; c < k; c++) { // column: the network's answer, tilted when they're words
      ctx.save();
      ctx.translate(left + c * cell + cell / 2, top - 3);
      if (!this.classes.digits) ctx.rotate(-Math.PI / 4);
      ctx.textAlign = this.classes.digits ? "center" : "left";
      ctx.fillStyle = "#7f8796";
      ctx.fillText(short[c], 0, 0);
      ctx.restore();
    }
  }

  // the series over the whole run, a marker at the current frame, and the current values in the header
  drawChart(chart, f) {
    const { canvas, series } = chart;
    if (canvas.parentElement.hidden) return;
    const { ctx, w, h } = this.context(canvas);
    const frames = this.run.manifest.frames;
    const y0 = (v) => (chart.log ? log10(v) : v);
    let lo = chart.lo ?? Infinity, hi = chart.hi ?? -Infinity;
    if (chart.lo == null) {
      for (const s of series) for (const v of s.values) if (v != null) { lo = Math.min(lo, y0(v)); hi = Math.max(hi, y0(v)); }
      if (!(hi - lo > 1e-9)) { hi = (hi === -Infinity ? 0 : hi) + 1; lo = (lo === Infinity ? 0 : lo) - 1; }
    }
    const pad = 4;
    const x = (i) => (i / Math.max(frames - 1, 1)) * (w - 2) + 1;
    const y = (v) => pad + (1 - (y0(v) - lo) / (hi - lo)) * (h - pad * 2);
    ctx.strokeStyle = GRID;
    ctx.lineWidth = 1;
    for (const g of [0.25, 0.5, 0.75]) {
      ctx.beginPath();
      ctx.moveTo(0, pad + g * (h - pad * 2));
      ctx.lineTo(w, pad + g * (h - pad * 2));
      ctx.stroke();
    }
    if (chart.chance != null) {
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = "rgba(255, 255, 255, 0.25)";
      ctx.beginPath();
      ctx.moveTo(0, y(chart.chance));
      ctx.lineTo(w, y(chart.chance));
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.strokeStyle = MARK;
    ctx.beginPath();
    ctx.moveTo(x(f), 0);
    ctx.lineTo(x(f), h);
    ctx.stroke();
    const now = [];
    for (const s of series) {
      const at = s.frames || null; // held-out series: values only on the tested frames
      const n = s.values.length;
      const step = at ? 1 : Math.max(1, Math.floor(n / (w * 2))); // at most ~2 points per pixel
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < n; i += step) {
        const v = s.values[i];
        if (v == null) continue;
        const px = x(at ? at[i] : i);
        started ? ctx.lineTo(px, y(v)) : ctx.moveTo(px, y(v));
        started = true;
      }
      ctx.stroke();
      // the value at the current frame (held-out: the latest test at or before it)
      let i = f;
      if (at) { i = -1; while (i + 1 < at.length && at[i + 1] <= f) i++; }
      const v = i >= 0 ? s.values[i] : null;
      if (v != null) {
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(x(at ? at[i] : i), y(v), 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
      const text = chart.format(v ?? NaN).replace("NaN%", "–").replace("NaN", "–");
      now.push(s.name ? tag(s.color, `${s.name} ${text}`) : text);
    }
    const html = now.join('<span class="sep"> · </span>');
    if (chart.label.innerHTML !== html) chart.label.innerHTML = html;
  }

  // the colour key: only entries for what's switched on right now
  drawKey(view) {
    const rows = [];
    const dot = (color, text) => rows.push(`<div class="key-row"><span class="key-dot" style="background:${color}"></span>${text}</div>`);
    const line = (color, text) => rows.push(`<div class="key-row"><span class="key-line" style="background:${color}"></span>${text}</div>`);
    const ramp = (stops, text) => rows.push(`<div class="key-row"><span class="key-ramp" style="background:linear-gradient(to right, ${stops.join(", ")})"></span>${text}</div>`);
    const group = (text) => rows.push(`<div class="key-group">${text}</div>`);

    group("Nodes");
    if (view.rewireNodes) {
      dot(P.growing, "Growing new connections");
      dot(P.pruned, "Losing connections (pruned)");
      dot(P.neutral, "Neither");
    } else {
      if (view.exposed) dot(P.exposed, "Exposed layer");
      if (view.hidden) dot(P.hidden, "Hidden layer");
      if (view.inhibitory && (view.exposed || view.hidden)) {
        dot(shade(view.hidden ? P.hidden : P.exposed, P.inhibitoryShade), "Inhibitory (darker)");
      }
    }
    if (view.firing) {
      ramp([P.neutral, P.charge], "Charging toward threshold");
      dot(P.spike, "Firing (spike)");
    }
    if (view.outputs) ramp([P.outputDim, P.outputLit], "Answer row: 0% → 100%");
    if (view.edges || view.newLinks || view.prunedLinks || view.flashes) group("Connections");
    if (view.edges) {
      line(P.weightPositive, "Positive weight (brighter = stronger)");
      line(P.weightNegative, "Negative weight");
    }
    if (view.newLinks) line(P.newLink, "New (fades as it ages)");
    if (view.prunedLinks) line(P.prunedLink, "Just pruned");
    if (view.flashes) dot(P.flash, "Collision");
    if (view.arrows) {
      group("Force arrows");
      ramp(view.arrowStops, "Slow → fast (length = pull)");
    }
    const html = rows.join("");
    if (html !== this.keySignature) {
      this.keySignature = html;
      el("colour-key").innerHTML = html;
    }
  }
}

function shade(hex, factor) {
  const n = parseInt(hex.slice(1), 16);
  const c = (v) => Math.round(v * factor).toString(16).padStart(2, "0");
  return `#${c(n >> 16)}${c((n >> 8) & 255)}${c(n & 255)}`;
}
