# NEXUS-3D

<p align="center">
  <a href="https://maxwelldalrymple.github.io/nexus-3d/demo.mp4"><img src="docs/demo.gif" alt="NEXUS-3D demo: highlights of the viewer" width="960"></a>
  <br><sub><b>Highlights.</b> <a href="https://maxwelldalrymple.github.io/nexus-3d/demo.mp4">Watch the complete tour in 1080p</a> (5 min 18 s, at 2x speed):<br>
  <a href="https://maxwelldalrymple.github.io/nexus-3d/demo.mp4#t=0">0:00 Runs and boxes</a> · <a href="https://maxwelldalrymple.github.io/nexus-3d/demo.mp4#t=37">0:37 Camera</a> · <a href="https://maxwelldalrymple.github.io/nexus-3d/demo.mp4#t=67">1:07 Playback</a> · <a href="https://maxwelldalrymple.github.io/nexus-3d/demo.mp4#t=88">1:28 Charts</a> · <a href="https://maxwelldalrymple.github.io/nexus-3d/demo.mp4#t=99">1:39 View</a> · <a href="https://maxwelldalrymple.github.io/nexus-3d/demo.mp4#t=118">1:58 Links and firing</a> · <a href="https://maxwelldalrymple.github.io/nexus-3d/demo.mp4#t=135">2:15 Rewiring and physics</a> · <a href="https://maxwelldalrymple.github.io/nexus-3d/demo.mp4#t=173">2:53 Slice</a> · <a href="https://maxwelldalrymple.github.io/nexus-3d/demo.mp4#t=187">3:07 Nodes and colours</a> · <a href="https://maxwelldalrymple.github.io/nexus-3d/demo.mp4#t=217">3:37 Groups</a> · <a href="https://maxwelldalrymple.github.io/nexus-3d/demo.mp4#t=249">4:09 Build and train a network</a> · <a href="https://maxwelldalrymple.github.io/nexus-3d/demo.mp4#t=291">4:51 Layouts and tooltips</a></sub>
</p>

**NEXUS-3D** (**N**etwork **EX**plorer for **U**nified **S**patial models, in 3D) is a 3D browser viewer for neural networks whose neurons live and move in space (formerly the
"Spatial Neural Inspection Tool"). It plays back runs recorded by
[SPARC](https://github.com/maxwelldalrymple/SPARC) (a spiking network whose neurons move with physics, rewire and learn), so you can watch every
neuron, connection, spike, collision and learning step, frame by frame and tick by tick.

The viewer is plain JavaScript (ES modules, [three.js](https://threejs.org) 0.170 loaded from a CDN), with no
build step. A small Python server (standard library only) serves it, serves the recorded runs from a SPARC
checkout, saves your layouts and can ask SPARC to build new runs.

## Quick start

```bash
# 1. get both repos side by side
git clone https://github.com/maxwelldalrymple/nexus-3d.git
git clone https://github.com/maxwelldalrymple/SPARC.git          # then follow SPARC's README to set it up and record a run

# 2. start the viewer (Python 3.10+, nothing to install)
cd nexus-3d
python serve.py                           # looks for ../SPARC
python serve.py --sparc /path/to/SPARC    # or point it anywhere (also: SPARC_HOME=/path/to/SPARC)
python serve.py --port 8771               # default port 8770 (also: SPARC_PORT)
```

Then open <http://localhost:8770/viewer/>. The run list comes from `<SPARC>/runs/index.json`. To record a
run in SPARC:

```bash
cd ../SPARC
.venv/bin/python -m sparc.run --frames 600 --image 8 --name lifelike     # one digit, lifelike neurons
.venv/bin/python -m sparc.run --dataset --epochs 3 --name mnist          # the whole MNIST training set
```

## Layout

```
README.md           this file
SKILLS.md           how to add to NEXUS-3D (for people and for AI coding agents)
serve.py            local server: /viewer/ (this repo), /runs/ (the SPARC checkout), /api/layouts, /api/run
viewer/
  index.html        the page: panels, controls, tooltips (data-tip), three.js import map
  css/style.css     all styling
  js/               the app: main.js plus one module per feature (table below)
layouts/            saved layouts (JSON): boxes, their runs, every setting, the place in time
docs/DESIGN.md      design notes: why three.js, the panel layout and colours, the Vector space panel
docs/demo.mp4, demo.gif   the demo video at the top of this README; DEMO-CHECKLIST.md lists what it must show
tools/record_demo.py, make_gif.py   re-record that demo (scripted tour, Playwright + Chrome) and cut the GIF (ffmpeg)
tests/              pytest tests for the server (request checking, layouts, path mapping)
.claude/skills/     the SKILLS.md playbook as a Claude Code skill
```

| Module | What it does |
|---|---|
| `js/main.js` | scene, run loading, playback, frames and ticks, the side panel and saved layouts |
| `js/vectorSpace.js` | Vector space panel: design a network and its space, then "Build & run" through SPARC |
| `js/customPanel.js`, `js/custom.js` | Custom connections: groups of named nodes, their links, distances and shapes |
| `js/dashboard.js` | loss, accuracy and readout charts |
| `js/arrows.js` | resultant (force) vectors as arrows |
| `js/inputImage.js` | the input image on the left wall |
| `js/labels.js` | node names |
| `js/classes.js`, `js/palette.js`, `js/colourPanel.js` | colour schemes and class colours |
| `js/hidePanel.js`, `js/rail.js`, `js/gizmo.js`, `js/tooltips.js`, `js/events.js` | panel hiding, the side rail, axis gizmo, tooltips, shared events |

## Using the viewer

- **Camera and playback.** Drag to orbit, scroll to zoom. Space plays or pauses, and the frame slider scrubs.
  C and L (or the checkboxes) show or hide connections and node names. The connections slider shows the
  strongest connections first. Hover any control for a tooltip.
- **Resultant vectors** (V). Each node's resultant force is drawn as an arrow. Length is pull strength, and
  colour and head size show actual speed, slow to fast along the "Arrow colours" scheme.
- **Output nodes** (O). The pinned answer row (0-9, teal). It is off by default.
- **Input image** (I). The image on the left wall: a 28 x 28 pixel grid at 20% opacity.
- **Size by mass** (M). Nodes are sized by |bias|. In collision runs this is the true collision sphere, with
  radius proportional to mass^(1/3).
- **Firing** (F). In spiking runs each frame's forward pass takes 30 ticks, and Play steps through every tick.
  Neurons heat toward orange as charge builds, burst bright yellow when they fire, then reset. The Tick slider,
  or the `,` and `.` keys, steps through the ticks.
- **Learning runs.** The readout shows the loss and the network's current pick (✓ when right). With Output
  nodes on, each output glows and grows with its probability.
- **Collisions** (K). Shows a flash at each impact.
- **Rewiring.** N shows new links (white, fading), P pruned links (orchid, fading), and G gold/orchid nodes
  (gold is growing, orchid lost a connection).
- **Vector space panel** (left). Set the exposed and hidden layers (rows x columns), the output row, the box
  size and padding (shown live), and the simulation settings. Then "Build & run" asks SPARC to build a fresh
  random network and opens it.
- **Custom connections panel** (right). Type node names into a group:
  - 1 name shows that node's connections.
  - 2 names draw a line between the pair, with its distance.
  - 3 or more draw lines between all of them, as a shape.

  Each group has its own colour. "Colour" can show nodes moving apart (red) or closer (blue), and groups are
  remembered in the browser.
- **Layouts.** Save the boxes, their runs, every setting and the place in time under a name, then reopen it later
  (it opens in the standard view).
  Layouts are files in `layouts/`.

## The run format (what SPARC writes, what the viewer reads)

Each run is a folder `runs/<name>/` holding a `manifest.json` and flat little-endian binary arrays. These
include `positions.bin`, `edges.bin`, `weights.bin`, `biases.bin`, `spikes.bin`, `charge.bin`, `voltage.bin`,
`threshold.bin`, `resultants.bin`, `collisions.bin`, `edge_life.bin` and `images.bin`. Their shapes and frame
counts are in the manifest. `runs/index.json` lists the runs. SPARC's `sparc/recorder.py` is the reference
writer: any simulator that writes the same files can be viewed here.

## API (localhost only)

| Request | Does |
|---|---|
| `GET /viewer/...` | the app |
| `GET /runs/...` | files from `<SPARC>/runs/` |
| `GET /api/layouts` | list saved layouts |
| `GET /api/layouts/<file>` | open one |
| `POST /api/layouts` | save `{name, layout}` |
| `DELETE /api/layouts/<file>` | remove one |
| `POST /api/run` | build a run from a Vector space setup; returns a job id (one job at a time) |
| `GET /api/run/<id>` | the job's status and last 20 lines of output |

Every setup is checked against fixed limits:
- names: letters, numbers, `-` and `_`
- at most 12 layers, 60 rows or columns per layer, and 6,000 nodes
- bounds and padding within range

SPARC is started with an argument list, never through a shell, and the server listens on 127.0.0.1 only.

## Tests

```bash
python -m pytest -q tests      # needs pytest; no SPARC checkout required
```

## Contributing

See [SKILLS.md](SKILLS.md).

## License

MIT. See [LICENSE](LICENSE).
