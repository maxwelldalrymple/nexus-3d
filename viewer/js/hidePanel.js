// The Nodes panel (hiding nodes): a list of picks typed one or several at a time (comma-separated), each a node,
// a whole layer, or a row or column, to hide (or to show alone). Picks are kept as text, so they
// survive switching runs and are worked out again for each run's layout. Every visit starts with none;
// a saved layout keeps them.
//
//   HB2 / EA0 / B2      one node (the shown name or the plain id; L + a number always means a layer)
//   L2 / layer 2        a whole layer (layers are numbered from 0, as in the node names)
//   L1-3                layers 1 to 3
//   L2 row 0 / L2 r0    a row of layer 2 (rows count from the bottom, from 0, like the node numbering)
//   L2 col 3 / L2 c3    a column of layer 2 (columns count from the left, from 0)
//   row 0 / col 3       that row or column in every layer (the answer row isn't included)
//   output / answers    the answer row (0-9); a single answer by its digit, e.g. 7
//   exposed / hidden    every exposed or every hidden layer

const STORAGE_KEY = "sparc.hiddenNodes";
const el = (id) => document.getElementById(id);

export class HidePanel {
  constructor(onChange) {
    this.onChange = onChange;
    this.picks = []; // { text, on }
    this.layout = null;
    try {
      localStorage.removeItem(STORAGE_KEY); // picks from older versions, which brought them back on every load
    } catch {
      // storage blocked: nothing to clear
    }
    el("hn-add").addEventListener("click", () => this.addFromInput());
    el("hn-input").addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") this.addFromInput();
    });
    el("hn-clear").addEventListener("click", () => {
      this.picks = [];
      this.changed();
    });
    el("hn-mode").addEventListener("change", () => this.changed());
  }

  // called when a run loads. layers: manifest layers; nodeLayer: each node's layer; names / ids: the
  // shown names (EA0) and plain ids (A0) of every node
  setRun(layers, nodeLayer, names, ids) {
    const starts = [];
    for (let i = 0; i < nodeLayer.length; i++) if (starts[nodeLayer[i]] === undefined) starts[nodeLayer[i]] = i;
    const index = new Map();
    names.forEach((name, i) => index.set(String(name).toUpperCase(), i));
    ids.forEach((id, i) => index.set(String(id).toUpperCase(), i));
    this.layout = { layers, starts, index };
    this.render();
  }

  // the nodes one pick covers in this run (null if it doesn't make sense here)
  resolve(text) {
    if (!this.layout) return null;
    const { layers, starts, index } = this.layout;
    const t = text.trim().toUpperCase().replace(/\s+/g, " ");
    // L + a number is always a layer (L1, L1-3, L2 row 0), even where a node has that plain id: that node is still
    // reachable by its shown name (EL1, HL1)
    if (index.has(t) && !/^L\d/.test(t)) return [index.get(t)];
    // whole kinds of layer by name: the answer row, every exposed layer, every hidden layer
    const kind = { OUTPUT: "output", OUTPUTS: "output", ANSWER: "output", ANSWERS: "output", "ANSWER ROW": "output",
                   EXPOSED: "exposed", HIDDEN: "hidden" }[t];
    if (kind) {
      const nodes = [];
      layers.forEach((layer, l) => {
        if (layer.kind === kind) for (let i = 0; i < layer.rows * layer.cols; i++) nodes.push(starts[l] + i);
      });
      return nodes.length ? nodes : null;
    }
    const m = t.match(/^(?:L|LAYER ?)?(\d+)(?:-(\d+))?(?: (ROW|R|COL|C|COLUMN) ?(\d+))?$/);
    const all = t.match(/^(ROW|R|COL|C|COLUMN) ?(\d+)$/);
    let from, to, line, k;
    if (all) {
      [from, to, line, k] = [0, layers.length - 1, all[1], Number(all[2])];
    } else if (m && /^(L|LAYER)/.test(t)) {
      [from, to, line, k] = [Number(m[1]), Number(m[2] ?? m[1]), m[3], Number(m[4])];
    } else {
      return null;
    }
    if (from > to || to >= layers.length) return null;
    const nodes = [];
    for (let l = from; l <= to; l++) {
      const { rows, cols, kind } = layers[l];
      if (kind === "output" && (all || from !== to)) continue; // the answer row only when asked for by number
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (line && /^R/.test(line) && r !== k) continue;
          if (line && /^C/.test(line) && c !== k) continue;
          nodes.push(starts[l] + r * cols + c);
        }
      }
    }
    return nodes.length ? nodes : null;
  }

  addFromInput() {
    const input = el("hn-input");
    const parts = input.value.split(",").map((s) => s.trim()).filter(Boolean);
    if (!parts.length) return;
    // add the ones that make sense; keep the rest in the box to fix
    const bad = parts.filter((p) => !this.resolve(p));
    for (const p of parts) {
      if (bad.includes(p) || this.picks.some((x) => x.text.toUpperCase() === p.toUpperCase())) continue;
      this.picks.push({ text: p, on: true });
    }
    input.value = bad.join(", ");
    this.error(bad.length ? `Not found in this run: ${bad.join(", ")}` : "");
    this.changed();
  }

  error(text) {
    el("hn-error").textContent = text;
  }

  // per node: 1 if drawn, as far as this panel is concerned; null when it leaves every node alone
  mask(n) {
    const active = this.picks.filter((p) => p.on);
    if (!active.length) return null;
    const picked = new Uint8Array(n);
    for (const p of active) for (const i of this.resolve(p.text) ?? []) picked[i] = 1;
    if (el("hn-mode").value === "only") return picked;
    return picked.map((v) => 1 - v);
  }

  changed() {
    this.render();
    this.onChange();
  }

  render() {
    const box = el("hn-picks");
    box.replaceChildren();
    this.picks.forEach((pick, k) => {
      const nodes = this.resolve(pick.text);
      const chip = document.createElement("span");
      chip.className = "chip" + (nodes ? "" : " missing") + (pick.on ? "" : " off");
      chip.textContent = nodes && nodes.length > 1 ? `${pick.text} · ${nodes.length}` : pick.text;
      chip.dataset.tip = nodes
        ? `Click to switch this pick ${pick.on ? "off" : "on"} without removing it.`
        : "This run has no such node, layer, row or column, so it's skipped.";
      chip.addEventListener("click", () => {
        pick.on = !pick.on;
        this.changed();
      });
      const remove = document.createElement("button");
      remove.className = "icon";
      remove.textContent = "×";
      remove.dataset.tip = `Remove ${pick.text}.`;
      remove.addEventListener("click", (ev) => {
        ev.stopPropagation();
        this.picks.splice(k, 1);
        this.changed();
      });
      chip.append(remove);
      box.append(chip);
    });
  }
}
