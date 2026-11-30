# Demo checklist

Every feature a viewer user can reach, taken from `viewer/index.html` and the input handlers in `viewer/js/`.
Last recording: 2026-11-29. `tools/record_demo.py` logs when each step is on screen; a frame at each logged moment was
looked at, and the script checks most actions really happened. `[x]` shown, `[ ]` missing.

## 1. Runs and boxes
- [x] Open the Run menu and see the list of recorded runs
- [x] Pick another run from it; the network, charts and timeline change
- [x] Pick a run of a different data set or version (title line and run stats change)
- [x] "+" ghosts fade in near a box (a faint grey; that is how the viewer draws them)
- [x] Click a ghost: it lights up
- [x] Double-click a ghost: a second box is added
- [x] Give the second box a different run
- [x] Click a box to step in
- [x] Click empty space to step out
- [x] Esc to step out
- [x] Switch between boxes; "Box 1 of 2" follows
- [x] Each box keeps its own settings, speed and position
- [x] Remove a box
- [x] Reset: clears every box and setting, after a confirmation

## 2. Camera
- [x] Drag to orbit
- [x] Scroll to zoom
- [x] Shift-drag or right-drag to pan
- [x] View all
- [x] Double-click a box to centre on it
- [x] Gizmo: click X, Y, Z and a plain ball (opposite side)
- [x] Gizmo: drag to turn
- [x] Gizmo: double-click a ball to spin the box
- [x] Spin power bar, slow to blur
- [x] Spin: Stop, then Straighten

## 3. Playback
- [x] Play and pause (Space)
- [x] Play button
- [x] Direction button
- [x] B key
- [x] Timeline drag
- [x] Right arrow steps forward
- [x] Left arrow steps back
- [x] Loop handles and Full run
- [x] Speed menu: slow, fast and extreme

## 4. Charts
- [x] Answer, probabilities, loss, accuracy, confidence, gradient size
- [x] Weight size, connections, collision counts, colour key
- [x] Scroll down to the mix-ups chart (confusion matrix)
- [x] Hide and show the charts

## 5. View panel
- [x] Size by mass (M)
- [x] Input image (I)
- [x] Image caption
- [x] Answer row (O) and answer names (U)
- [x] Exposed nodes off and on
- [x] Hidden nodes off and on
- [x] Node names (L)
- [x] Box label
- [x] Box outline
- [x] Axes at the corner

## 6. Links and Firing panels
- [x] Connections on and off (C)
- [x] Strongest slider
- [x] Firing (F)
- [x] Tick by tick with "." and the Tick slider
- [x] Back a tick with ","
- [x] Play with firing on: ticks run by themselves

## 7. Rewire and Physics panels
- [x] Rewire panel opened
- [x] New links (N), pruned links (P), gold / orchid nodes (G) together
- [x] Each of the three on its own
- [x] Force arrows (V) and arrow colours
- [x] Every arrow colour scheme
- [x] Arrow length
- [x] Collision flashes (K)

## 8. Slice panel
- [x] Width: size and position
- [x] Height: size and position
- [x] Depth: size and position
- [x] Whole box

## 9. Nodes panel
- [x] Show only these
- [x] Hide these
- [x] Pick by layer
- [x] Pick by single node, layer range (L1-3), row, column, and answers
- [x] Click and remove single picks
- [x] Colour nodes
- [x] Choose another colour, recolour an entry, remove one entry
- [x] Clear all, clear colours

## 10. Groups panel
- [x] One name, a pair with distance, a shape
- [x] Select an earlier group and add to it
- [x] Change a group's colour
- [x] Remove a name, remove a group
- [x] Down arrow lists node names
- [x] Lines only, nodes only
- [x] Distances off and on
- [x] Apart / closer (strict)
- [x] Apart / closer (dynamic)
- [x] Clear all

## 11. Build panel
- [x] Layer counts and Set layers
- [x] Rows and columns
- [x] Add a layer, edit one, remove one
- [x] Output row off and on
- [x] Size x, y, z and padding x, y, z, with live spacing
- [x] Neuron types: lifelike, simple spiking, smooth
- [x] Training: one digit
- [x] Quick test and full training listed
- [x] Choose the digit
- [x] Learn off and on
- [x] Frames and run name
- [x] Learning rate, bounciness, drag, starting wiring
- [x] Rewire, personal space, signal falloff, seed
- [x] Build & run; the new run opens
- [x] The new run appears in the Run menu

## 12. Layouts and everything else
- [x] Save a layout, load a layout
- [x] Delete a layout (only the one the demo saved)
- [x] Settings come back as they were
- [x] Panel closed with its x, and by clicking its icon again
- [x] Tooltips

Not listed: the Settings button, which is hidden in the page ("none yet").

## Recording notes
- Browser drop-down lists and confirmation boxes are drawn by the system, so Chrome's screencast can't see them. That
  is why picking a run looked like nothing happened. The recorder must draw the list's real options beside the menu.
- Change the viewer, change this list, re-record the chapter it belongs to.
