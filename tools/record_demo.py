"""Record the README demo (docs/demo.mp4 at 1080p, docs/demo.gif): a scripted, captioned tour of every feature.

    python serve.py --port 8781 --sparc ../SPARC          # in another terminal; needs SPARC's sparc-3 run
    uv run --with playwright python tools/record_demo.py frames http://localhost:8781
    cd frames && ffmpeg -f concat -safe 0 -i list.txt -vf "fps=30,format=yuv420p" -c:v libx264 -preset slow \\
        -crf 16 -movflags +faststart ../docs/demo.mp4 && cd ..
    cd docs && python ../tools/make_gif.py      # the README preview GIF, cut from the highlights

Uses the installed Google Chrome (headless, GPU) through Playwright and records Chrome's own screencast, so the
video keeps real time even on a busy machine. The Build step really trains a small network through SPARC
(a run called nexus-demo-build), and the Layouts step saves a layout called "Demo tour"; delete both afterwards
if you don't want them. Edit the tour below: cap() sets the caption, card() a full-screen card, key() presses a
shortcut, click() glides the cursor to an element and clicks it.
"""
import base64
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

OUT = Path(sys.argv[1]); OUT.mkdir(exist_ok=True)
BASE = (sys.argv[2] if len(sys.argv) > 2 else "http://localhost:8781").rstrip("/")
W, H = 1920, 1080

OVERLAY = """
() => {
  const css = document.createElement('style');
  css.textContent = `
  #demo-cap{position:fixed;left:50%;bottom:112px;transform:translateX(-50%);z-index:99999;display:block;text-align:center;
    background:rgba(12,14,20,.9);border:1px solid rgba(255,255,255,.16);border-radius:18px;padding:15px 26px;
    font:600 28px/1.3 Inter,system-ui,-apple-system,sans-serif;color:#f1f3f5;box-shadow:0 10px 36px rgba(0,0,0,.5);
    transition:opacity .25s;white-space:nowrap}
  #demo-cap kbd{display:inline-block;margin:0 3px;vertical-align:2px;font:700 22px/1 ui-monospace,Menlo,monospace;background:#2b3240;border:1px solid #4a5468;border-bottom-width:4px;
    border-radius:9px;padding:7px 12px;color:#fff}
  #demo-cap .sub{font-weight:400;color:#adb5bd;font-size:23px}
  #demo-step{position:fixed;left:50%;bottom:178px;transform:translateX(-50%);z-index:99999;font:700 15px Inter,system-ui,sans-serif;
    letter-spacing:.14em;text-transform:uppercase;color:#74c0fc;transition:opacity .25s;text-shadow:0 2px 8px #000}
  #demo-card{position:fixed;inset:0;z-index:99998;display:flex;flex-direction:column;align-items:center;justify-content:center;
    background:rgba(9,10,14,.86);color:#f1f3f5;font-family:Inter,system-ui,-apple-system,sans-serif;transition:opacity .4s;text-align:center}
  #demo-card h1{font-size:104px;margin:0;letter-spacing:2px} #demo-card p{font-size:34px;color:#ced4da;margin:20px 0 0}
  #demo-card code{font:500 30px ui-monospace,Menlo,monospace;background:#1c2230;border:1px solid #343c4e;padding:12px 20px;border-radius:12px;color:#e9ecef}
  #demo-card .small{font-size:25px;color:#868e96}
  #demo-cursor{position:fixed;z-index:100000;width:30px;height:30px;margin:-4px 0 0 -4px;pointer-events:none;
    background:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path d='M3 2l7 19 2.5-7.5L20 11z' fill='white' stroke='black' stroke-width='1.4'/></svg>") no-repeat}
  #demo-cursor.down::after{content:'';position:absolute;left:-15px;top:-15px;width:40px;height:40px;border-radius:50%;border:4px solid #4dabf7;opacity:.9}`;
  document.head.appendChild(css);
  for (const id of ['demo-cap','demo-step','demo-card','demo-cursor']) { const d=document.createElement('div'); d.id=id; document.body.appendChild(d); }
  for (const id of ['demo-cap','demo-step','demo-card']) document.getElementById(id).style.opacity=0;
  document.getElementById('demo-card').style.pointerEvents='none';
  const c=document.getElementById('demo-cursor'); c.style.left='960px'; c.style.top='620px';
  addEventListener('mousemove', e=>{c.style.left=e.clientX+'px'; c.style.top=e.clientY+'px';}, true);
  addEventListener('mousedown', ()=>c.classList.add('down'), true);
  addEventListener('mouseup', ()=>c.classList.remove('down'), true);
}
"""

with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome", headless=True, args=["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"])
    pg = b.new_page(viewport={"width": W, "height": H})
    pg.goto(f"{BASE}/viewer/?run=sparc-3"); pg.wait_for_timeout(3500)
    pg.click("text=View all"); pg.wait_for_timeout(1800)
    pg.evaluate(OVERLAY)

    frames = []  # (file, timestamp) from Chrome's own screencast: far cheaper than screenshots
    cdp = pg.context.new_cdp_session(pg)

    def on_frame(ev):
        f = OUT / f"f{len(frames):05d}.jpg"
        f.write_bytes(base64.b64decode(ev["data"]))
        frames.append([f.name, ev["metadata"]["timestamp"]])
        cdp.send("Page.screencastFrameAck", {"sessionId": ev["sessionId"]})

    cdp.on("Page.screencastFrame", on_frame)
    cdp.send("Page.startScreencast", {"format": "jpeg", "quality": 95, "maxWidth": W, "maxHeight": H, "everyNthFrame": 2})

    T0 = time.time()
    mouse = [960.0, 620.0]

    def hold(sec):
        end = time.time() + sec
        while time.time() < end:
            pg.wait_for_timeout(40)

    def cap(html, step=None):
        print(f"{time.time() - T0:6.1f}s  {html[:60]}", flush=True)
        pg.evaluate("h => { const c=document.getElementById('demo-cap'); c.innerHTML=h; c.style.opacity=h?1:0; }", html)
        if step is not None:
            pg.evaluate("h => { const c=document.getElementById('demo-step'); c.textContent=h; c.style.opacity=h?1:0; }", step)

    def card(html):
        pg.evaluate("h => { const c=document.getElementById('demo-card'); c.innerHTML=h; c.style.opacity=h?1:0;"
                    " document.getElementById('demo-cursor').style.display=h?'none':''; }", html)

    def glide(x1, y1, sec=0.6, drag=False):
        x0, y0 = mouse
        pg.mouse.move(x0, y0)
        if drag: pg.mouse.down()
        start = time.time()
        while True:  # time-based, so a busy machine doesn't stretch the move
            k = min(1.0, (time.time() - start) / sec); e = k * k * (3 - 2 * k)
            pg.mouse.move(x0 + (x1 - x0) * e, y0 + (y1 - y0) * e)
            if k >= 1.0: break
            pg.wait_for_timeout(16)
        if drag: pg.mouse.up()
        mouse[:] = [x1, y1]

    def centre(sel):
        bb = pg.locator(sel).first.bounding_box()
        return bb["x"] + bb["width"] / 2, bb["y"] + bb["height"] / 2

    def click(sel, sec=0.55, after=0.5):
        x, y = centre(sel); glide(x, y, sec); pg.mouse.click(x, y); hold(after)

    def rail(label, after=0.9):
        click(f'#rail button:has-text("{label}")', after=after)

    def press(code):  # a shortcut: drop focus from any menu or field first (the viewer ignores keys typed into them)
        pg.evaluate("() => document.activeElement && document.activeElement.blur()")
        pg.keyboard.press(code)

    def key(code, after=1.2):
        press(code); hold(after)

    def type_into(sel, text, after=0.3):
        click(sel, after=0.1); pg.keyboard.press("Meta+A"); pg.keyboard.type(text, delay=70); hold(after)

    def slide(sel, frac0, frac1, sec=1.2):
        bb = pg.locator(sel).first.bounding_box()
        y = bb["y"] + bb["height"] / 2
        x0, x1 = bb["x"] + 8 + (bb["width"] - 16) * frac0, bb["x"] + 8 + (bb["width"] - 16) * frac1
        glide(x0, y, 0.4); glide(x1, y, sec, drag=True)

    def frame_to(v):
        pg.evaluate("v => { const f=document.getElementById('frame'); f.value=v; f.dispatchEvent(new Event('input',{bubbles:true})); }", v)

    def focused():
        return not pg.evaluate("() => document.body.classList.contains('no-focus')")

    def enter_box():
        for x, y in [(960, 540), (900, 480), (1020, 470), (880, 620), (1040, 620), (960, 400)]:
            glide(x, y, 0.35); pg.mouse.click(x, y, delay=60); hold(0.15)
            if focused(): return
        raise SystemExit("box never got focus")

    def zoom_in(notches=4, x=840, y=520):
        glide(x, y, 0.4)
        for _ in range(notches): pg.mouse.wheel(0, -120); hold(0.07)
        hold(0.5)

    def box_run():
        return pg.locator(".box-context select").first.input_value()

    def playing(on):
        if (pg.inner_text("#play").strip() == "Pause") != on: press("Space")

    # ---------------------------------------------------------------- 0. title
    card("<h1>NEXUS-3D</h1><p>See inside a neural network whose neurons live and move in 3D</p>"
         "<p class='small'>The full tour · every feature · recorded from a real SPARC training run</p>")
    hold(4.0); card(""); hold(0.4)

    # ---------------------------------------------------------------- 1. the space
    cap("Every run sits in its own box in one shared 3D space", "The space")
    glide(960, 560, 1.0); hold(1.2)
    cap("Move near a box: the <b>+</b> ghosts around it add another run beside it", "The space")
    glide(1420, 560, 1.4); glide(1420, 300, 1.0); glide(960, 860, 1.2); hold(0.6)
    cap("Click a box to step inside it · <kbd>Esc</kbd> steps back out", "The space")
    enter_box(); frame_to(0); hold(0.6); zoom_in(2); hold(1.0)

    # ---------------------------------------------------------------- 2. camera
    cap("Drag to orbit · scroll to zoom", "Camera")
    glide(800, 470, 0.5); glide(1150, 560, 1.6, drag=True); glide(860, 420, 1.4, drag=True)
    for _ in range(7): pg.mouse.wheel(0, -120); hold(0.06)
    hold(0.6)
    for _ in range(7): pg.mouse.wheel(0, 120); hold(0.06)
    cap("<b>View all</b> frames every box · <b>Reset</b> puts the camera back", "Camera")
    click("#topbar button:has-text('View all')", after=1.6)
    if not focused(): enter_box()
    zoom_in(2)
    glide(300, 940, 0.6)

    # ---------------------------------------------------------------- 3. playback
    cap("<kbd>Space</kbd> plays the run: neurons move and rewire while the network learns", "Playback")
    click("#speed-btn", after=0.5); click('#speed-menu button >> text="10×"', after=0.2)
    glide(300, 940, 0.4); playing(True); hold(3.0)
    cap("The dashboard: the answer, its probabilities, loss, accuracy and confidence, live", "Playback")
    hold(3.8)
    cap("<kbd>B</kbd> or <b>Forward / Backward</b> plays training in reverse", "Playback")
    click("#direction", after=2.4); click("#direction", after=0.6)
    cap("Drag the yellow handles to loop just one part of training", "Playback")
    x, y = centre("#range-in"); glide(x, y, 0.5); glide(x + 300, y, 1.0, drag=True); mouse[:] = [x + 300, y]
    x, y = centre("#range-out"); glide(x, y, 0.5); glide(x - 380, y, 1.0, drag=True); mouse[:] = [x - 380, y]
    hold(2.2)
    click("#range-reset", after=0.4)
    cap("Drag the timeline to scrub · <kbd>←</kbd> <kbd>→</kbd> step one frame · speeds from 0.0001× to 10,000×", "Playback")
    playing(False)
    x, y = centre("#frame"); glide(x - 300, y, 0.5); glide(x + 250, y, 1.4, drag=True)
    glide(960, 620, 0.5)
    for _ in range(6): key("ArrowRight", 0.18)
    hold(0.8)

    # ---------------------------------------------------------------- 4. connections
    cap("<kbd>C</kbd> connections on / off", "Connections"); key("KeyC", 1.6)
    rail("Links")
    cap("<b>Strongest</b>: show only the strongest connections", "Connections")
    slide("#edges", 1.0, 0.12, 1.6); hold(1.0); slide("#edges", 0.12, 0.45, 0.8)
    key("KeyC", 0.3); rail("Links", after=0.3)

    # ---------------------------------------------------------------- 5. firing
    cap("<kbd>F</kbd> firing: neurons glow as charge builds and flash when they spike", "Neurons"); key("KeyF", 2.0)
    cap("<kbd>,</kbd> <kbd>.</kbd> or the Tick slider: step through each 1 ms tick of one look at the image", "Neurons")
    glide(960, 620, 0.3)
    for _ in range(12): key("Period", 0.24)
    rail("Firing"); slide("#tick", 0.3, 0.95, 1.6); hold(0.6); rail("Firing", after=0.2)
    key("KeyF", 0.3)

    # ---------------------------------------------------------------- 6. rewiring and physics
    cap("<kbd>N</kbd> new links · <kbd>P</kbd> pruned links · <kbd>G</kbd> gold nodes are growing, orchid ones lost a link", "Rewiring")
    glide(300, 940, 0.4)
    for k in ("KeyN", "KeyP", "KeyG"): press(k)
    playing(True); hold(4.0); playing(False)
    for k in ("KeyN", "KeyP", "KeyG"): press(k)
    cap("<kbd>V</kbd> force arrows: the pull on each neuron, coloured by its speed", "Physics"); key("KeyV", 2.0)
    rail("Physics")
    cap("Pick the arrow colours and length · <kbd>K</kbd> collision flashes", "Physics")
    x, y = centre("#arrow-scheme"); glide(x, y, 0.5); pg.select_option("#arrow-scheme", index=1); hold(1.0)
    pg.select_option("#arrow-scheme", index=2); hold(0.8)
    slide("#arrow-length", 0.5, 0.95, 1.0); hold(0.6)
    press("KeyK"); playing(True); hold(2.6); playing(False)
    pg.select_option("#arrow-scheme", index=0)
    for k in ("KeyV", "KeyK"): press(k)
    rail("Physics", after=0.2)

    # ---------------------------------------------------------------- 7. what's drawn
    rail("View")
    cap("<b>View</b>: <kbd>I</kbd> the input image · <kbd>O</kbd> the answer row · <kbd>U</kbd> answer names", "What's drawn")
    glide(960, 620, 0.4)
    for k in ("KeyI", "KeyO", "KeyU"): key(k, 0.7)
    hold(1.4)
    cap("<kbd>M</kbd> size by mass · <kbd>L</kbd> node names · hide layers, box label, outline and axes", "What's drawn")
    key("KeyM", 1.2); key("KeyM", 0.3); key("KeyL", 1.6); key("KeyL", 0.2)
    click("#show-hidden", after=1.2); click("#show-hidden", after=0.3)
    click("#show-box-label", after=1.4); click("#show-box-label", after=0.2)
    for k in ("KeyI", "KeyO", "KeyU"): press(k)
    rail("View", after=0.2)

    # ---------------------------------------------------------------- 8. slice
    rail("Slice")
    cap("<b>Slice</b>: cut the box down to a window or a thin cross-section", "Slice")
    slide("#clip-size-x", 1.0, 0.18, 1.4); slide("#clip-pos-x", 0.5, 0.15, 1.2); slide("#clip-pos-x", 0.15, 0.85, 1.6)
    hold(0.6); click("#clip-reset", after=0.6); rail("Slice", after=0.2)

    # ---------------------------------------------------------------- 9. nodes
    rail("Nodes")
    cap("<b>Nodes</b>: show only some nodes, by name, layer, row or column", "Nodes")
    x, y = centre("#hn-mode"); glide(x, y, 0.5); pg.select_option("#hn-mode", index=1); hold(0.4)
    type_into("#hn-input", "L1"); click("#hn-add", after=2.0); click("#hn-clear", after=0.6)
    cap("…or colour them: here layer 0 in orange", "Nodes")
    type_into("#nc-input", "L0"); click("#nc-add", after=2.2); click("#nc-clear", after=0.4)
    rail("Nodes", after=0.2)

    # ---------------------------------------------------------------- 10. groups
    rail("Groups")
    cap("<b>Groups</b>: one name draws that neuron's connections", "Custom connections")
    type_into("#cc-input", "HE1"); click("#cc-add", after=2.0)
    cap("Two names: the line between them and its distance · three or more: a shape", "Custom connections")
    click("#cc-new-group", after=0.3)
    for n in ("EA0", "EY0"): type_into("#cc-input", n, 0.1); click("#cc-add", after=0.4)
    hold(1.2)
    click("#cc-new-group", after=0.3)
    for n in ("HA1", "HF1", "HK1", "HP1"): type_into("#cc-input", n, 0.1); click("#cc-add", after=0.3)
    hold(1.0)
    cap("Colour the lines by whether those neurons move apart (red) or closer (blue)", "Custom connections")
    x, y = centre("#cc-colour"); glide(x, y, 0.5); pg.select_option("#cc-colour", index=2)
    glide(300, 940, 0.4); playing(True); hold(3.4); playing(False)
    click("#cc-clear", after=0.4); rail("Groups", after=0.2)

    # ---------------------------------------------------------------- 11. build
    rail("Build")
    cap("<b>Build</b>: design a new network, its space and its training", "Build a network")
    type_into("#vs-hidden", "2", 0.1); click("#vs-apply", after=0.6)
    x, y = centre("#vs-data"); glide(x, y, 0.5); pg.select_option("#vs-data", "digit"); hold(0.5)
    pg.locator("#vs-name").scroll_into_view_if_needed()
    type_into("#vs-frames", "200", 0.1); type_into("#vs-name", "nexus-demo-build", 0.3)
    cap("<b>Build &amp; run</b>: SPARC trains it right now, and it opens here", "Build a network")
    click("#vs-build", after=0.2)
    for _ in range(60):
        hold(0.5)
        if "nexus-demo-build" in (pg.locator(".box-context select").first.input_value() or ""): break
    hold(1.0); frame_to(0); zoom_in(2); glide(300, 940, 0.4); playing(True); hold(3.4); playing(False)
    rail("Build", after=0.2)

    # ---------------------------------------------------------------- 12. layouts
    cap("<b>Layouts</b>: save everything as it is (boxes, runs, settings, camera) under a name", "Layouts")
    click("#layouts-btn", after=0.4)
    type_into("#layout-name", "Demo tour", 0.3); click("#layout-save", after=1.4)
    cap("…and load one back: here two runs side by side, each with its own timeline", "Layouts")
    click("#layouts-panel button:has-text('Load') >> nth=-1", after=1.6)
    if pg.locator("#layouts-panel").is_visible(): click("#layouts-btn", after=0.3)
    click("#topbar button:has-text('View all')", after=1.4)
    hold(0.4)
    def label_off():
        if pg.is_checked("#show-labels"): press("KeyL")

    def box_chip():
        return pg.inner_text("#box-label").strip()

    enter_box(); label_off()  # entering a box swings the camera onto it; the other box sits to its right
    cap("Click either box: the menu, timeline and charts follow the one you're in", "Layouts")
    hold(1.4)
    first = box_chip()
    for x, y in [(1450, 540), (1400, 500), (1500, 600), (1350, 560), (1550, 480)]:
        glide(x, y, 0.5); pg.mouse.click(x, y, delay=60); hold(0.3)
        if focused() and box_chip() != first: break
    label_off(); hold(1.6)
    glide(300, 940, 0.4); playing(True); hold(2.6); playing(False)

    # ---------------------------------------------------------------- 13. tidy up the screen
    cap("Hover anything for a tooltip · the chart button hides the dashboard", "Everywhere")
    if not focused(): enter_box()
    x, y = centre("#speed-btn"); glide(x, y, 0.6); hold(1.8)
    click("#toggle-dashboard", after=1.4); click("#toggle-dashboard", after=0.8)

    # ---------------------------------------------------------------- 14. end card
    cap("", "")
    card("<h1>NEXUS-3D</h1><p>Run it locally:</p><p><code>python serve.py --sparc ../SPARC</code></p>"
         "<p>then open <b>localhost:8770/viewer/</b></p>"
         "<p class='small' style='margin-top:40px'>github.com/maxwelldalrymple/nexus-3d · runs recorded with github.com/maxwelldalrymple/SPARC</p>")
    hold(5.0)
    END = time.time()
    cdp.send("Page.stopScreencast"); pg.wait_for_timeout(300)
    b.close()

lines = []
for i, (f, t) in enumerate(frames):
    d = (frames[i + 1][1] - t) if i + 1 < len(frames) else max(0.1, END - t)
    lines += [f"file '{f}'", f"duration {d:.4f}"]
lines.append(f"file '{frames[-1][0]}'")
(OUT / "list.txt").write_text("\n".join(lines) + "\n")
print(len(frames), "frames", round(frames[-1][1] - frames[0][1], 1), "s")
