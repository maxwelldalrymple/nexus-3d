// The Vector space panel: design the network (layers, rows x columns, output row), its space (size and
// padding) and the simulation settings, then ask the local server (sparc/serve.py) to build a new run.

const el = (id) => document.getElementById(id);
const MNIST_OUTPUTS = 10;

export class VectorSpacePanel {
  // onBuilt(name): called when a new run has finished building
  constructor(onBuilt) {
    this.onBuilt = onBuilt;
    this.layers = [];
    this.dirty = false; // true once the user edits, so loading another run doesn't overwrite their design

    el("vs-apply").addEventListener("click", () => {
      this.layers = layersFromCounts(
        int("vs-exposed"), int("vs-exposed-rows"), int("vs-exposed-cols"),
        int("vs-hidden"), int("vs-hidden-rows"), int("vs-hidden-cols"),
      );
      this.edited();
    });
    el("vs-add-layer").addEventListener("click", () => {
      const lastHidden = [...this.layers].reverse().find((l) => l.kind === "hidden");
      const template = lastHidden ?? this.layers[this.layers.length - 1] ?? { rows: 5, cols: 5 };
      this.layers.splice(Math.max(this.layers.length - 1, 0), 0, { kind: "hidden", rows: template.rows, cols: template.cols });
      this.edited();
    });
    el("vs-build").addEventListener("click", () => this.build());
    for (const input of el("vs-body").querySelectorAll("input, select")) {
      if (!input.closest("#vs-layers") && !input.closest(".vs-quick")) input.addEventListener("input", () => this.edited(false));
    }
    for (const id of SPACE_SLIDERS) el(id).addEventListener("input", showSliderValues);
    el("vs-data").addEventListener("change", showDataFields);
    showDataFields();
    this.layers = layersFromCounts(2, 5, 5, 3, 6, 6);
    this.render();
  }

  // show the setup of the run that's playing, unless the user is in the middle of designing one
  loadFrom(manifest) {
    if (this.dirty) return;
    const outputs = manifest.layers.filter((l) => l.kind === "output");
    this.layers = manifest.layers.filter((l) => l.kind !== "output").map((l) => ({ kind: l.kind, rows: l.rows, cols: l.cols }));
    el("vs-outputs").checked = outputs.length > 0;
    const [bx, by, bz] = manifest.bounds;
    const [px, py, pz] = manifest.padding ?? [200, 200, 200];
    Object.entries({ "vs-bx": bx, "vs-by": by, "vs-bz": bz, "vs-px": px, "vs-py": py, "vs-pz": pz })
      .forEach(([id, v]) => { el(id).value = v; });
    showSliderValues();
    const t = manifest.training;
    if (t) {
      el("vs-neuron").value = t.neuron ?? "smooth";  // runs from before neuron types were saved: smooth
      el("vs-lr").value = ""; // the best setting for whatever is built next
      el("vs-falloff").value = t.falloff_scale ?? 0;
    }
    el("vs-train").checked = Boolean(t);
    if (manifest.input_image) {
      el("vs-data").value = manifest.input_image.per_frame ? (t?.dataset?.epochs > 1 ? "full" : "test") : "digit";
      if (manifest.input_image.label != null) el("vs-digit").value = String(manifest.input_image.label);
      showDataFields();
    }
    if (manifest.physics?.mode === "dynamics") {
      el("vs-restitution").value = manifest.physics.restitution;
      el("vs-drag").value = manifest.physics.drag;
      el("vs-repulsion").value = manifest.physics.repulsion ?? 0;
    }
    el("vs-rewire").checked = Boolean(manifest.rewiring);
    el("vs-density").value = manifest.rewiring?.density ?? 1;
    el("vs-frames").value = manifest.frames;
    this.render();
  }

  edited(rerender = true) {
    this.dirty = true;
    if (rerender) this.render();
    else this.summarise();
  }

  render() {
    const box = el("vs-layers");
    box.replaceChildren();
    this.layers.forEach((layer, i) => {
      const row = document.createElement("div");
      row.className = "vs-layer";
      row.dataset.tip = `Layer ${i}: ${layer.kind}, ${layer.rows} rows x ${layer.cols} columns (nodes named ${layer.kind === "exposed" ? "E" : "H"}A${i}, ${layer.kind === "exposed" ? "E" : "H"}B${i}, ...).`;
      const tag = document.createElement("span");
      tag.className = "tag";
      tag.textContent = `L${i}`;
      const kind = document.createElement("select");
      kind.add(new Option("Exposed", "exposed"));
      kind.add(new Option("Hidden", "hidden"));
      kind.value = layer.kind;
      kind.addEventListener("change", () => { layer.kind = kind.value; this.edited(); });
      const rows = sizeInput(layer.rows, "rows", (v) => { layer.rows = v; this.edited(false); });
      const cols = sizeInput(layer.cols, "columns", (v) => { layer.cols = v; this.edited(false); });
      const times = document.createElement("span");
      times.textContent = "×";
      const remove = document.createElement("button");
      remove.className = "icon";
      remove.textContent = "×";
      remove.dataset.tip = "Remove this layer.";
      remove.disabled = this.layers.length <= 1;
      remove.addEventListener("click", () => { this.layers.splice(i, 1); this.edited(); });
      row.append(tag, kind, rows, times, cols, remove);
      box.append(row);
    });
    this.summarise();
  }

  setup() {
    return {
      name: el("vs-name").value.trim(),
      layers: this.layers,
      outputs: el("vs-outputs").checked ? MNIST_OUTPUTS : 0,
      bounds: ["vs-bx", "vs-by", "vs-bz"].map(num),
      padding: ["vs-px", "vs-py", "vs-pz"].map(num),
      neuron: el("vs-neuron").value,
      data: el("vs-data").value,
      digit: int("vs-digit"),
      train: el("vs-train").checked,
      lr: el("vs-lr").value === "" ? null : num("vs-lr"),
      frames: int("vs-frames"),
      restitution: num("vs-restitution"),
      drag: num("vs-drag"),
      falloff: num("vs-falloff"),
      density: num("vs-density"),
      repulsion: num("vs-repulsion"),
      growth: el("vs-rewire").checked ? 0.15 : 0,
      prune: el("vs-rewire").checked,
      seed: el("vs-seed").value === "" ? null : int("vs-seed"),
    };
  }

  summarise() {
    const s = this.setup();
    const sizes = s.layers.map((l) => l.rows * l.cols);
    const nodes = sizes.reduce((a, b) => a + b, 0) + s.outputs;
    let edges = 0;
    for (let i = 0; i + 1 < sizes.length; i++) edges += sizes[i] * sizes[i + 1];
    if (sizes.length) edges += sizes[sizes.length - 1] * s.outputs;
    el("vs-summary").textContent = `${nodes.toLocaleString()} nodes · ${edges.toLocaleString()} connections` +
      ` · ${s.layers.length} layers${s.outputs ? " + output row" : ""}`;

    // spacing that results: layers spread along x inside the padding; nodes across y and z
    const gap = (length, pad, count) => (count > 1 ? (length - 2 * pad) / (count - 1) : 0);
    const layerGap = gap(s.bounds[0], s.padding[0], s.layers.length);
    const biggest = s.layers.reduce((a, l) => (l.rows * l.cols > a.rows * a.cols ? l : a), s.layers[0] ?? { rows: 1, cols: 1 });
    const rowGap = gap(s.bounds[1], s.padding[1], biggest.rows);
    const colGap = gap(s.bounds[2], s.padding[2], biggest.cols);
    el("vs-spacing").textContent = `Layers ${Math.round(layerGap)} apart · nodes ${Math.round(rowGap)} × ${Math.round(colGap)} apart`;
  }

  async build() {
    const status = el("vs-status");
    const button = el("vs-build");
    status.classList.remove("error");
    button.disabled = true;
    status.textContent = "Building…";
    try {
      const res = await fetch("../api/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(this.setup()),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? `server said ${res.status}`);
      const done = await this.wait(body.job);
      status.textContent = done.output.filter((line) => line.trim()).slice(-4).join("\n");
      this.dirty = false;
      await this.onBuilt(body.name);
    } catch (err) {
      status.classList.add("error");
      status.textContent = err.message.includes("Failed to fetch") || err.message.includes("404")
        ? "The viewer's server can't build runs. Start it with: .venv/bin/python -m sparc.serve"
        : err.message;
    } finally {
      button.disabled = false;
    }
  }

  async wait(job) {
    for (;;) {
      await new Promise((r) => setTimeout(r, 700));
      const res = await fetch(`../api/run/${job}`);
      const body = await res.json();
      if (body.status === "running") {
        el("vs-status").textContent = `Building… ${body.output[body.output.length - 1] ?? ""}`;
        continue;
      }
      if (body.status === "failed") throw new Error(`Build failed:\n${body.output.slice(-6).join("\n")}`);
      return body;
    }
  }
}

// exposed layers come first (all but one) and last, hidden ones in between - the original code's rule
function layersFromCounts(exposed, eRows, eCols, hidden, hRows, hCols) {
  const ex = () => ({ kind: "exposed", rows: eRows, cols: eCols });
  const hid = () => ({ kind: "hidden", rows: hRows, cols: hCols });
  const front = Math.max(exposed - 1, exposed > 0 ? 1 : 0);
  const back = exposed >= 2 ? 1 : 0;
  return [
    ...Array.from({ length: front }, ex),
    ...Array.from({ length: hidden }, hid),
    ...Array.from({ length: back }, ex),
  ];
}

function sizeInput(value, what, onChange) {
  const input = document.createElement("input");
  input.type = "number";
  input.min = "1";
  input.max = "60";
  input.value = value;
  input.setAttribute("aria-label", what);
  input.addEventListener("input", () => {
    const v = Math.round(Number(input.value));
    if (v >= 1 && v <= 60) onChange(v);
  });
  return input;
}

const num = (id) => Number(el(id).value);
const int = (id) => Math.round(Number(el(id).value));

// the space's size and padding sliders, each with its value written beside it
const SPACE_SLIDERS = ["vs-bx", "vs-by", "vs-bz", "vs-px", "vs-py", "vs-pz"];
function showSliderValues() {
  for (const id of SPACE_SLIDERS) document.getElementById(`${id}-label`).textContent = document.getElementById(id).value;
}

// one digit: pick which digit and how many frames; all the images: the run decides the frames itself
function showDataFields() {
  const digit = document.getElementById("vs-data").value === "digit";
  document.getElementById("vs-digit-row").hidden = !digit;
  document.getElementById("vs-frames-row").hidden = !digit;
}
