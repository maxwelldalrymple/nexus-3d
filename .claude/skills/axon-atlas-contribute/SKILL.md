---
name: axon-atlas-contribute
description: How to add features to Axon Atlas, the 3D viewer for SPARC runs (spiking neurons moving in 3D). Covers the ground rules, recipes for overlays, panels and server endpoints, and the checks before a pull request. Use whenever changing anything in viewer/ or serve.py.
---

# SKILLS: adding to the Axon Atlas

This file is the playbook for anyone adding to the viewer, people and AI coding agents alike. A copy that
Claude Code loads automatically lives in `.claude/skills/axon-atlas-contribute/SKILL.md`. Keep the two the same.

## Ground rules

1. **No build step.** Plain ES modules in `viewer/js/`, with three.js from the import map in `index.html`. Don't
   add bundlers, frameworks or npm packages. A new feature is a new module plus a small hook in `main.js`.
2. **The server stays standard library only.** `serve.py` uses no third-party packages. It never runs a shell,
   it checks every request against fixed limits, and it listens on 127.0.0.1 only. Any new endpoint must do
   the same and come with tests in `tests/test_serve.py`.
3. **Don't break the run format.** The viewer reads what SPARC's `sparc/recorder.py` writes. If a feature
   needs new data, add a new optional file or manifest key. Old runs must still open, so check the key exists
   before using it.
4. **Every control gets a tooltip and a keyboard shortcut where it makes sense.** Document them in the
   README's "Using the viewer" section.
5. **Big runs must stay smooth.** Think thousands of nodes, tens of thousands of edges and hundreds of
   frames. Reuse geometries and buffers (InstancedMesh, BufferGeometry) and update them in place. Never
   rebuild the scene each frame.

## Recipes

**Add a toggle/overlay**
1. Model it on `viewer/js/arrows.js`: one class (for example `ResultantArrows`) whose constructor builds its meshes once
   on the run's group and whose `update(...)` changes them in place. It also has a `visible` flag.
2. In `viewer/js/main.js`, build it where the run is loaded (see `arrows = new ResultantArrows(...)`), only if the run
   recorded what it needs.
3. Add a checkbox with `data-tip` in `viewer/index.html`. In the draw step, set `.visible` from the checkbox and call
   `update` only while it's visible (see the `showResultants` block). Add the key next to the existing
   shortcuts.

**Add a panel**
- Follow `customPanel.js` and `vectorSpace.js`: one module, its HTML in `index.html`, its state saved in
  layouts if it should be restored.

**Add a server endpoint**
1. Add a `do_GET`/`do_POST` branch in `serve.py` that validates its input with `number()`, `BadRequest` and
   fixed limits.
2. Add tests, then run `python -m pytest -q tests`.

**Show a new recorded quantity**
1. Add it to SPARC's recorder first, as an optional file in the manifest.
2. Then read it here, behind a manifest check.

## Before you open a pull request

- `python -m pytest -q tests` passes.
- Start `python serve.py --sparc <a SPARC checkout with runs>`. Open an old run and a new one, play,
  scrub, and toggle your feature. Check the browser console has no errors.
- The README is updated (controls, API and layout tables).
- One feature per pull request, with a screenshot or short clip.
