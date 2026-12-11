// The Custom connections panel: groups of nodes, typed one or several at a time (comma-separated): node names, or
// the Nodes panel's picks (a layer L2, a range L1-3, a row or column: L2 row 0, row 0, col 3, a kind: hidden).
// Holds the groups as names (so they survive switching runs) and reports every change. Every visit starts
// with none: groups are kept by saving a layout (Layouts menu), not restored on their own.

import { GROUP_COLORS, groupKind } from "./custom.js";

const STORAGE_KEY = "nn3d.customGroups";
const el = (id) => document.getElementById(id);

export class CustomPanel {
  constructor(onChange) {
    this.onChange = onChange;
    this.nodeIds = new Set();
    this.groups = [[]];
    this.colors = []; // chosen colour per group; missing entries use the default palette
    this.active = 0;
    try {
      localStorage.removeItem(STORAGE_KEY); // groups from older versions, which brought them back on every load
    } catch {
      // storage blocked: nothing to clear
    }

    el("cc-add").addEventListener("click", () => this.addFromInput());
    el("cc-input").addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") this.addFromInput();
    });
    el("cc-new-group").addEventListener("click", () => {
      if (this.groups[this.groups.length - 1].length === 0) this.active = this.groups.length - 1;
      else this.active = this.groups.push([]) - 1;
      this.changed();
      el("cc-input").focus();
    });
    el("cc-clear").addEventListener("click", () => {
      this.groups = [[]];
      this.colors = [];
      this.active = 0;
      this.changed();
    });
    for (const id of ["cc-show", "cc-colour", "cc-distances"]) {
      el(id).addEventListener("change", () => this.onChange());
    }
  }

  get options() {
    return {
      showMode: el("cc-show").value,
      colourMode: el("cc-colour").value,
      showDistances: el("cc-distances").checked,
    };
  }

  // called when a run loads: offer its node names (as shown on the labels, e.g. EA0 / HB2) and flag any
  // saved names it doesn't have. Groups store the plain ids; names are only for showing and typing.
  setNodeIds(ids, names = ids) {
    this.nodeIds = new Set(ids);
    this.nameOf = new Map(ids.map((id, i) => [id, names[i]]));
    this.idOf = new Map(names.map((name, i) => [name, ids[i]]));
    const list = el("node-ids");
    list.replaceChildren(...names.map((name) => new Option(name)));
    this.render();
  }

  name(id) {
    return this.nameOf?.get(id) ?? id;
  }

  // one typed part -> node ids: a node by its shown name (EA0, HB2) or plain id (A0), or a pick covering several
  // (resolvePick, from the Nodes panel); null if this run has none
  idsOf(part) {
    const typed = part.trim().toUpperCase();
    const id = this.idOf?.get(typed) ?? typed;
    if (this.nodeIds.has(id) && !/^L\d/.test(typed)) return [id];
    return this.resolvePick?.(part) ?? null;
  }

  addFromInput() {
    const input = el("cc-input");
    const parts = input.value.split(",").map((s) => s.trim()).filter(Boolean);
    if (!parts.length) return;
    const group = this.groups[this.active];
    const bad = [];
    for (const part of parts) {
      const ids = this.idsOf(part);
      if (!ids) bad.push(part);
      else for (const id of ids) if (!group.includes(id)) group.push(id);
    }
    input.value = bad.join(", ");
    this.error(bad.length ? `Not found in this run: ${bad.join(", ")}` : "");
    this.changed();
  }

  error(text) {
    el("cc-error").textContent = text;
  }

  colorOf(g) {
    return this.colors[g] ?? GROUP_COLORS[g % GROUP_COLORS.length];
  }

  changed() {
    this.render();
    this.onChange();
  }

  render() {
    const box = el("cc-groups");
    box.replaceChildren();
    this.groups.forEach((group, g) => {
      const row = document.createElement("div");
      row.className = "cc-group" + (g === this.active ? " active" : "");
      row.dataset.tip = "Click to select this group; new names are added to the selected group.";
      row.addEventListener("click", () => {
        this.active = g;
        this.changed();
      });

      const head = document.createElement("div");
      head.className = "cc-group-head";
      // the coloured dot is a colour picker: lines and distances update live while picking
      const swatch = document.createElement("label");
      swatch.className = "swatch";
      swatch.style.background = this.colorOf(g);
      swatch.dataset.tip = "Click to change this group's colour.";
      swatch.addEventListener("click", (ev) => ev.stopPropagation()); // don't also select the group
      const picker = document.createElement("input");
      picker.type = "color";
      picker.value = this.colorOf(g);
      picker.setAttribute("aria-label", "Group colour");
      picker.addEventListener("input", () => {
        this.colors[g] = picker.value;
        swatch.style.background = picker.value;
        this.onChange(); // redraw without rebuilding the panel, so the picker stays open
      });
      picker.addEventListener("change", () => this.changed());
      swatch.append(picker);
      const kind = document.createElement("span");
      kind.textContent = describe(group.map((id) => this.name(id)));
      const remove = iconButton("×", "Remove this group.", () => {
        this.groups.splice(g, 1);
        this.colors.splice(g, 1);
        if (this.groups.length === 0) this.groups.push([]);
        this.active = Math.min(this.active, this.groups.length - 1);
        this.changed();
      });
      head.append(swatch, kind, remove);

      const chips = document.createElement("div");
      chips.className = "chips";
      for (const id of group) {
        const chip = document.createElement("span");
        chip.className = "chip" + (this.nodeIds.has(id) ? "" : " missing");
        chip.textContent = this.name(id);
        if (!this.nodeIds.has(id)) chip.dataset.tip = "This run has no node with this name, so it's skipped.";
        chip.append(iconButton("×", `Remove ${id} from this group.`, () => {
          group.splice(group.indexOf(id), 1);
          this.changed();
        }));
        chips.append(chip);
      }
      row.append(head, chips);
      box.append(row);
    });
  }
}

function describe(group) {
  switch (groupKind(group.length)) {
    case "empty": return "Empty: add a node";
    case "node": return `${group[0]} and its connections`;
    case "pair": return "Pair";
    default: return `Shape · ${group.length} nodes`;
  }
}

function iconButton(text, tip, onClick) {
  const b = document.createElement("button");
  b.className = "icon";
  b.textContent = text;
  b.dataset.tip = tip;
  b.addEventListener("click", (ev) => {
    ev.stopPropagation(); // don't also select the group
    onClick();
  });
  return b;
}
