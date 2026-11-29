// Node colours: give any nodes a colour of your own. Each entry is one pick, or several separated by commas
// (one group, one colour), typed the same way as the Nodes panel's picks: a node (HB2), a layer (L2), a range
// (L1-3), a row or column of a layer (L2 row 0, L2 col 3), a row or column in every layer (row 0), or a kind
// (output, exposed, hidden). Later entries win where they overlap. Click the swatch to change an entry's colour,
// the chip to switch it off for now, x to remove it. Kept per box and in saved layouts, like the Nodes picks.

import * as THREE from "three";

const el = (id) => document.getElementById(id);

export class ColourPanel {
  // resolve(text): the node indices a pick covers in this run, or null (the Nodes panel's resolver)
  constructor(resolve) {
    this.resolve = resolve;
    this.entries = []; // { text, color: "#rrggbb", on }
    el("nc-add").addEventListener("click", () => this.addFromInput());
    el("nc-input").addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") this.addFromInput();
    });
    el("nc-clear").addEventListener("click", () => {
      this.entries = [];
      this.render();
    });
  }

  // the nodes an entry covers: every comma-separated part together, or null if none of them is in this run
  nodesOf(text) {
    const nodes = text.split(",").flatMap((part) => this.resolve(part.trim()) ?? []);
    return nodes.length ? nodes : null;
  }

  addFromInput() {
    const input = el("nc-input");
    const parts = input.value.split(",").map((s) => s.trim()).filter(Boolean);
    if (!parts.length) return;
    const bad = parts.filter((p) => !this.resolve(p));
    const good = parts.filter((p) => !bad.includes(p));
    if (good.length) this.entries.push({ text: good.join(", "), color: el("nc-color").value, on: true });
    input.value = bad.join(", ");
    el("nc-error").textContent = bad.length ? `Not found in this run: ${bad.join(", ")}` : "";
    this.render();
  }

  // per node: a THREE.Color of its own, or null to keep the usual colour; null overall when nothing is set
  colours(n) {
    const active = this.entries.filter((e) => e.on);
    if (!active.length) return null;
    const out = new Array(n).fill(null);
    for (const e of active) {
      const c = new THREE.Color(e.color);
      for (const i of this.nodesOf(e.text) ?? []) if (i < n) out[i] = c;
    }
    return out;
  }

  render() {
    const box = el("nc-entries");
    box.replaceChildren();
    this.entries.forEach((entry, k) => {
      const nodes = this.nodesOf(entry.text);
      const chip = document.createElement("span");
      chip.className = "chip" + (nodes ? "" : " missing") + (entry.on ? "" : " off");
      const swatch = document.createElement("input");
      swatch.type = "color";
      swatch.className = "swatch";
      swatch.value = entry.color;
      swatch.dataset.tip = "Change this colour.";
      swatch.addEventListener("click", (ev) => ev.stopPropagation());
      swatch.addEventListener("input", () => { entry.color = swatch.value; });
      const label = document.createElement("span");
      label.textContent = nodes && nodes.length > 1 ? `${entry.text} · ${nodes.length}` : entry.text;
      chip.dataset.tip = nodes
        ? `Click to switch this colour ${entry.on ? "off" : "on"} without removing it.`
        : "This run has none of these nodes, so it's skipped.";
      chip.addEventListener("click", () => {
        entry.on = !entry.on;
        this.render();
      });
      const remove = document.createElement("button");
      remove.className = "icon";
      remove.textContent = "×";
      remove.dataset.tip = `Remove ${entry.text}.`;
      remove.addEventListener("click", (ev) => {
        ev.stopPropagation();
        this.entries.splice(k, 1);
        this.render();
      });
      chip.append(swatch, label, remove);
      box.append(chip);
    });
  }
}
