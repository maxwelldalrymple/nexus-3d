# Axon Atlas: design notes

> Taken from the SPARC lab notebook (where the viewer started, as the "Spatial Neural Inspection Tool").
> File names are as they were then: `viewer/*.js` are now in `viewer/js/`, `style.css` in `viewer/css/`, and
> `sparc/serve.py` is `serve.py` here.

## Viewer: library comparison (2026-11-01, decided: three.js)

| Library | Smooth to roughly | Interaction | Animation over training | Verdict |
|---|---|---|---|---|
| matplotlib | hundreds of points (CPU-drawn) | basic rotate, laggy | slow, redraws every frame | fine for quick plots only |
| Plotly | ~100k points; lines get heavy fast | good: rotate, hover, zoom | frame-based, rebuilds traces, sluggish when large | good for quick dashboards, not this |
| PyVista / VTK | millions (GPU) | good, desktop window | possible, clunky timelines and UI | strong for science, weak for custom UI |
| three.js | 100k+ nodes, millions of line segments (GPU, instanced) | full control: orbit, click, hover, timeline scrubbing | update GPU buffers in place each frame, 60 fps | best fit |

Plan: Python (numpy) simulates and writes compact binary frames; a three.js page in the browser loads
and plays them. Nodes = one instanced mesh, connections = one line-segment buffer, so both stay one draw
call each. Very large networks: show the strongest connections by default (threshold / top-k) so the
picture stays readable.


## Viewer layout + colours (built 2026-11-02: viewer/index.html, style.css, dashboard.js, palette.js)

- Layout chosen by the owner: controls sidebar on the left (foldable sections: View, Connections, Neurons,
  Rewiring, Physics, Custom connections, Build network), lab dashboard on the right (answer, 0-9 probabilities,
  loss and connection charts with a playhead, a colour key that lists only what is switched on), slim timeline
  at the bottom. The top-bar buttons hide either panel. Under 1100px wide the dashboard starts hidden; under
  640px the panels go full width and the sidebar starts hidden too.
- Palette "Classic bright, white answer" (all colours in palette.js): blue exposed, red hidden, white answer row,
  orange/violet weights, gold growing, orchid pruned.
- Training charts (owner, 2026-11-02): loss (log), accuracy, confidence in the right digit, gradient size (log),
  weight size, connections. Violet = the training image (accuracy averaged over the last 20 frames); cyan = 200
  held-out images (the last rows of train.csv, never trained on), tested every 10 frames (`--eval-every`,
  `--eval-size`). Today it trains on one image, so held-out accuracy sits near chance; these charts matter once
  Step 3 trains on the full dataset. Recorded in manifest training.grad_norm / weight_norm / validation.
- Hiding nodes (owner, 2026-11-02): View has Exposed nodes / Hidden nodes switches; the Nodes section takes
  picks like Custom connections: a node (HB2), a layer (L2, L1-3), a row or column of a layer (L2 row 0, L2 col 3;
  rows from the bottom, columns from the left, from 0) or of every layer (row 0, col 3), or whole kinds: output
  (the answer row), exposed, hidden; an answer by its digit (7). Hovering the section or box lists all of this. Hide these / Show only
  these; click a pick to switch it off, x to remove; saved in the browser. Hidden nodes take their lines and names.
- Several runs in one space (owner, 2026-11-02): every run sits in its own box, and boxes stand edge to edge
  (sharing walls) on a floor grid in the one 3D scene: columns along x, rows along z. Click a box to select it
  (blue outline): the menu, run picker, timeline, speed and charts then show and control that box; every box keeps
  its own settings and its own playback, so boxes can show different runs or the same run at different moments.
  Each empty slot next to a box, in all 8 directions, holds a dashed ghost box with a "+"; clicking it adds a box
  there with the selected box's run and settings: one click only picks (lights up) a ghost, a double-click fills it.
  Ghosts only exist in the overview: while you're in a box they're hidden and can't be clicked (owner: zoomed in, a
  click could add a box by accident). Remove box / View all in the top bar; double-click a box to
  turn the camera around it. The layout (slots + runs) is remembered in the browser. (A first version with
  separate viewers in a 2D grid was rejected: "only 1 3d space", "the boxes are connected to each other".)
- Defaults (owner, 2026-11-02): a run opens on its last frame (the trained network), paused until Play; the answer row
  and the input image start switched off, and so do node names: a run opens as just the nodes. Boxes can also stack: ghosts straight above and below every box.
- In and out of boxes (owner, 2026-11-02): the page opens on the whole space with only the title and View all.
  Clicking a box goes "into" it (blue outline) and the camera glides over to centre and frame it (also for a
  newly added box once it loads; grabbing the view stops the glide): its menu, charts, timeline and run picker appear. Clicking empty space
  or pressing Esc steps back out and hides them; keyboard shortcuts only act while in a box.
- Top bar (owner, 2026-11-02, "looks shit"): logo + name + "SPARC-dev-1 · MNIST digits" on the left; while in a box, a
  middle group with the box chip, run picker, a short size line (full detail on hover) and Remove; on the right View
  all, Layouts, Reset (and the charts toggle in a box), all icon buttons of one height. Reset (with a confirm) clears
  every box and setting back to the starting view: one box with the first run; saved layouts are kept.
- Autosave (owner, 2026-11-02, "where did the settings go?"): the whole session (every box, its settings, moment,
  playback, range; the camera) is saved in the browser every 2 s and when the page closes, and restored on open.
- Saved layouts (owner, 2026-11-02): the top bar's Layouts menu saves everything under a name (every box: slot, run,
  all its switches and menus, custom groups, hidden-node picks, frame and play state, connections slider; which box
  was selected; the camera) as layouts/<name>.json via the viewer's server, and loads it back. Ghost boxes are
  invisible until the mouse comes near one (they were in the line of sight).
- Clean start (owner, 2026-11-02): custom-connection groups and hidden-node picks are no longer restored from browser
  memory on load (an old saved group drew a white star in a box); a saved layout is how to keep them.
- Box label (owner, 2026-11-02): a per-box switch in View (off by default) puts a label above the box with its model and
  run, e.g. "SPARC-dev-1 · mnist". The global Settings menu (options for every box) is kept but hidden until it has a setting.
  sparc.run records the model in each run ("SPARC-dev-1", or "SPARC-dev-1 variant" when physics, rewiring or lifelike neurons are off).
- Box size (owner, 2026-11-02): per box, Width (x), Height (y) and Depth (z) sliders cut the box down to a window,
  each with an "at" slider for where the window sits. Nothing is squashed: clipping planes cut nodes, lines, arrows
  and the image at the window's faces (a node on the edge shows only its inside part; nodes are drawn double-sided
  so cut ones look solid). Size 0 is a cross-section: the plane keeps a 1-unit slab and each node it passes through
  is drawn as the disc where it's cut (radius from how far its centre is off the plane). Only one size can be 0;
  the others then stay at least 1. Node names show only for nodes inside the window. Whole box resets it. A box cut
  down to a sliver stays clickable (its click area is never thinner than 6% of the box).
  Boxes are packed along each line of the grid (owner: "stay touching always"): a stack (same column and row) packs
  up and down, a row packs side to side, a column front to back. When a box is cut down, the boxes right next to it
  on that axis move in to touch it, keeping their own size; empty slots count as whole boxes.
  Picking a box by clicking: a node under the mouse picks its box; otherwise, of the boxes the ray passes through,
  one you're not already in wins (the ray to a neighbour often passes through the current box first). In the overview,
  by what you see: the mouse on a ghost's + sign picks that ghost (beside a cut-down box a ghost, being a whole box,
  overlaps neighbours); anywhere else over a box picks the box; a ghost's outline only where no box is under the mouse.
- New boxes start with the page's default settings (empty groups and node picks), never the settings of the box
  you were in (owner, 2026-11-02).
  Cut nodes are always solid (owner: "never hollow"): every face of the window that cuts into the box draws a
  filled cap, the disc where it slices each node, in the node's colour.
- Build network → Training (owner, 2026-11-02): replaces "Image #". Quick test (every image, 1 pass, the default),
  Full training (every image, 3 passes), One digit (the first training image of a chosen digit, with Frames).
  Learning rate blank = the best default for that kind of training.
- Playback (owner, 2026-11-02): speeds up to 10,000x; a Forward / Backward button (shortcut B); two yellow handles
  on the timeline set the start and end of the part to watch, and playback loops inside them either way (nothing is
  cut from the run; Full run resets). Direction and range are per box and saved in layouts.
  Arrow keys (in a box): right / left step one frame on / back and pause; holding repeats.
  The speed picker opens upward with every speed visible. Space plays / pauses the selected box from anywhere
  (also right after clicking Play, which used to cancel out).
- Settings rail (owner, 2026-11-02, "hard to use"): the sidebar list is replaced by a strip of labelled icons on the
  left (View, Links, Firing, Rewire, Physics, Slice, Nodes, Groups, Build; viewer/rail.js). Clicking one opens just
  that group's panel, sized to its settings, with a header saying in plain words what it's for; clicking it again or
  the x closes it. One panel at a time; the rail shows only while you're in a box.
- Tooltips (owner, 2026-11-02): normal cursor (no question mark); a tip appears only after the mouse rests ~0.9 s on
  something, any movement restarts the wait, clicking or scrolling hides it, and focusing a box never shows one.
- The "Input: digit N" caption has its own switch (Image caption), off by default (owner, 2026-11-02).

## Vector space panel (built 2026-11-01: viewer/vectorSpace.js, sparc/serve.py)

Left-side panel to design a network and build it without the command line: exposed and hidden layer
counts with their rows × columns (exposed layers placed first and last, as in the original code), each
layer editable on its own, output row on/off (10 = MNIST), box size and padding per axis (resulting
spacing shown live), and simulation settings (neurons, image, learn, learning rate, frames, bounciness,
drag, falloff, seed, run name). "Build & run" posts to the local server (sparc/serve.py, 127.0.0.1 only),
which validates everything against fixed limits and runs sparc.run; the viewer then opens the new run.

