"""Record the README demo (docs/demo.mp4, docs/demo.gif): a scripted 60-second tour with captions.

    python serve.py --port 8781 --sparc ../SPARC          # in another terminal; needs SPARC's sparc-3 run
    uv run --with playwright python tools/record_demo.py frames http://localhost:8781
    cd frames && ffmpeg -f concat -safe 0 -i list.txt -vf "fps=30,format=yuv420p" -c:v libx264 -crf 20 \
        -movflags +faststart ../docs/demo.mp4 && cd ..
    ffmpeg -i docs/demo.mp4 -vf "fps=10,scale=800:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle" docs/demo.gif

Uses the installed Google Chrome (headless, GPU) through Playwright and records Chrome's own screencast, so the
video keeps real time even on a busy machine. Edit the tour at the bottom: cap() sets the caption, card() a full
screen card, key() presses a shortcut, glide() moves (or drags) the mouse.
"""
import json, sys, time
from pathlib import Path
from playwright.sync_api import sync_playwright

OUT = Path(sys.argv[1]); OUT.mkdir(exist_ok=True)
URL = (sys.argv[2] if len(sys.argv) > 2 else "http://localhost:8781").rstrip("/") + "/viewer/?run=sparc-3"
W, H = 1280, 720

OVERLAY = """
() => {
  const css = document.createElement('style');
  css.textContent = `
  #demo-cap{position:fixed;left:50%;bottom:78px;transform:translateX(-50%);z-index:99999;display:flex;gap:10px;align-items:center;
    background:rgba(12,14,20,.88);border:1px solid rgba(255,255,255,.14);border-radius:14px;padding:11px 18px;
    font:600 19px/1.3 Inter,system-ui,-apple-system,sans-serif;color:#f1f3f5;box-shadow:0 8px 30px rgba(0,0,0,.45);
    transition:opacity .25s;white-space:nowrap}
  #demo-cap kbd{font:700 15px/1 ui-monospace,Menlo,monospace;background:#2b3240;border:1px solid #4a5468;border-bottom-width:3px;
    border-radius:7px;padding:5px 9px;color:#fff}
  #demo-cap .sub{font-weight:400;color:#adb5bd;font-size:16px}
  #demo-card{position:fixed;inset:0;z-index:99998;display:flex;flex-direction:column;align-items:center;justify-content:center;
    background:rgba(9,10,14,.82);color:#f1f3f5;font-family:Inter,system-ui,-apple-system,sans-serif;transition:opacity .4s;text-align:center}
  #demo-card h1{font-size:64px;margin:0;letter-spacing:1px} #demo-card p{font-size:22px;color:#ced4da;margin:14px 0 0}
  #demo-card code{font:500 19px ui-monospace,Menlo,monospace;background:#1c2230;border:1px solid #343c4e;padding:8px 14px;border-radius:9px;color:#e9ecef}
  #demo-cursor{position:fixed;z-index:100000;width:22px;height:22px;margin:-3px 0 0 -3px;pointer-events:none;
    background:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path d='M3 2l7 19 2.5-7.5L20 11z' fill='white' stroke='black' stroke-width='1.4'/></svg>") no-repeat}
  #demo-cursor.down::after{content:'';position:absolute;left:-12px;top:-12px;width:30px;height:30px;border-radius:50%;border:3px solid #4dabf7;opacity:.9}`;
  document.head.appendChild(css);
  for (const id of ['demo-cap','demo-card','demo-cursor']) { const d=document.createElement('div'); d.id=id; document.body.appendChild(d); }
  document.getElementById('demo-cap').style.opacity=0; document.getElementById('demo-card').style.opacity=0;
  document.getElementById('demo-card').style.pointerEvents='none';
  const c=document.getElementById('demo-cursor'); c.style.left='640px'; c.style.top='420px';
  addEventListener('mousemove', e=>{c.style.left=e.clientX+'px'; c.style.top=e.clientY+'px';}, true);
  addEventListener('mousedown', ()=>c.classList.add('down'), true);
  addEventListener('mouseup', ()=>c.classList.remove('down'), true);
}
"""

with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome", headless=True, args=["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"])
    pg = b.new_page(viewport={"width": W, "height": H})
    pg.goto(URL); pg.wait_for_timeout(3500)
    pg.click("text=View all"); pg.wait_for_timeout(1800)
    pg.evaluate(OVERLAY)
    frames = []  # (file, timestamp) from Chrome's own screencast: far cheaper than screenshots
    import base64
    cdp = pg.context.new_cdp_session(pg)
    def on_frame(ev):
        f = OUT / f"f{len(frames):05d}.jpg"
        f.write_bytes(base64.b64decode(ev["data"]))
        frames.append([f.name, ev["metadata"]["timestamp"]])
        cdp.send("Page.screencastFrameAck", {"sessionId": ev["sessionId"]})
    cdp.on("Page.screencastFrame", on_frame)
    cdp.send("Page.startScreencast", {"format": "jpeg", "quality": 92, "maxWidth": W, "maxHeight": H, "everyNthFrame": 2})

    def shot():
        pg.wait_for_timeout(45)

    def hold(sec, step=None):
        end = time.time() + sec
        while time.time() < end:
            if step: step()
            pg.wait_for_timeout(40)

    T0 = time.time()
    def cap(html):
        print(f"{time.time()-T0:6.1f}s  {html[:50]}", flush=True)
        pg.evaluate("h => { const c=document.getElementById('demo-cap'); c.innerHTML=h; c.style.opacity=h?1:0; }", html)

    def card(html):
        pg.evaluate("h => { const c=document.getElementById('demo-card'); c.innerHTML=h; c.style.opacity=h?1:0; document.getElementById('demo-cursor').style.display=h?'none':''; }", html)

    def glide(x0, y0, x1, y1, sec, drag=False):
        pg.mouse.move(x0, y0)
        if drag: pg.mouse.down()
        start = time.time()
        while True:  # time-based, so a busy machine doesn't stretch the move
            k = min(1.0, (time.time() - start) / sec); e = k * k * (3 - 2 * k)
            pg.mouse.move(x0 + (x1 - x0) * e, y0 + (y1 - y0) * e)
            if k >= 1.0: break
            pg.wait_for_timeout(16)
        if drag: pg.mouse.up()

    def key(code, after=1.6):
        pg.keyboard.press(code); hold(after)

    def frame_to(v):
        pg.evaluate("v => { const f=document.getElementById('frame'); f.value=v; f.dispatchEvent(new Event('input',{bubbles:true})); }", v)

    def speed(v):
        pg.evaluate("v => { const s=document.getElementById('speed'); const o=[...s.options].find(o=>o.textContent.trim()===v); s.value=o.value; s.dispatchEvent(new Event('change',{bubbles:true})); s.dispatchEvent(new Event('input',{bubbles:true})); }", v)

    # 0. title
    card("<h1>NEXUS-3D</h1><p>See inside a neural network whose neurons live and move in 3D</p>"
         "<p style='font-size:17px;color:#868e96'>A 60-second tour · recorded from a real SPARC training run</p>")
    hold(3.6); card(""); hold(0.5)

    # 1. focus a box
    cap("Click a run to inspect it <span class='sub'>· pick runs from the Run menu</span>")
    glide(900, 560, 640, 380, 1.0)
    for x, y in [(640, 380), (600, 330), (690, 300), (560, 420), (720, 420), (640, 250)]:
        pg.mouse.move(x, y); pg.mouse.click(x, y, delay=60); shot(); shot()
        if not pg.evaluate("() => document.body.classList.contains('no-focus')"): break
    else:
        raise SystemExit("box never got focus")
    hold(2.0)
    frame_to(0); hold(0.8)

    # 2. camera
    cap("Drag to orbit · scroll to zoom")
    glide(560, 330, 820, 380, 1.6, drag=True)
    glide(820, 380, 600, 300, 1.4, drag=True)
    for _ in range(6): pg.mouse.wheel(0, -120); shot()
    hold(0.6)
    for _ in range(6): pg.mouse.wheel(0, 120); shot()
    pg.mouse.move(150, 630)

    # 3. play
    cap("<kbd>Space</kbd> plays the run: neurons move and rewire while the network learns")
    speed("10×"); key("Space", 0.2)
    cap("<kbd>Space</kbd> play / pause <span class='sub'>· the dashboard shows the answer, loss and accuracy as it learns</span>")
    hold(7.5)
    cap("Drag the timeline to scrub through training <span class='sub'>· the speed menu goes from 0.0001× to 10,000×</span>")
    glide(700, 685, 760, 685, 0.2); pg.keyboard.press("Space")
    glide(600, 685, 1000, 685, 1.6, drag=True); hold(0.8)
    pg.mouse.move(640, 380)

    # 4. connections
    cap("<kbd>C</kbd> connections on / off"); key("KeyC", 1.6); key("KeyC", 1.4)

    # 5. firing and ticks
    cap("<kbd>F</kbd> firing: neurons glow as charge builds and flash when they spike")
    key("KeyF", 2.2)
    cap("<kbd>,</kbd> <kbd>.</kbd> step through each 1 ms tick of one look at the image")
    for _ in range(14): pg.keyboard.press("Period"); hold(0.28)
    hold(0.6)
    key("KeyF", 0.4)

    # 6. physics
    cap("<kbd>V</kbd> force arrows: the pull on each neuron, coloured by its speed")
    key("KeyV", 2.6)
    cap("<kbd>K</kbd> collision flashes · <kbd>N</kbd> <kbd>P</kbd> new and pruned links")
    pg.keyboard.press("KeyK"); pg.keyboard.press("KeyN"); pg.keyboard.press("KeyP"); key("Space", 3.6); pg.keyboard.press("Space")
    for k in ["KeyV", "KeyK", "KeyN", "KeyP"]: pg.keyboard.press(k)

    # 7. input and answers
    cap("<kbd>I</kbd> the input image · <kbd>O</kbd> the answer neurons, sized by probability")
    pg.keyboard.press("KeyI"); key("KeyO", 3.0)
    cap("<kbd>L</kbd> node names <span class='sub'>· hover anything for a tooltip</span>")
    key("KeyL", 2.4); pg.keyboard.press("KeyL"); pg.keyboard.press("KeyI"); pg.keyboard.press("KeyO")

    # 8. panels
    cap("Every setting lives in the rail on the left")
    glide(640, 380, 44, 112, 0.9); pg.mouse.click(44, 112); hold(1.6)
    glide(44, 112, 44, 395, 0.7); pg.mouse.click(44, 395); hold(1.6)
    cap("<span><b>Groups</b>: pick neurons by name to draw their links, distances and shapes</span>")
    glide(44, 395, 44, 508, 0.5); pg.mouse.click(44, 508); hold(2.0)
    cap("<span><b>Build</b>: design a new network and train it with SPARC, right from the viewer</span>")
    glide(44, 508, 44, 565, 0.5); pg.mouse.click(44, 565); hold(2.6)
    pg.mouse.click(44, 565); hold(0.4)
    glide(44, 565, 640, 380, 0.6)

    # 9. end card
    cap("")
    card("<h1>NEXUS-3D</h1><p>Run it locally:</p><p><code>python serve.py --sparc ../SPARC</code></p>"
         "<p>then open <b>localhost:8770/viewer/</b></p>"
         "<p style='font-size:17px;color:#868e96;margin-top:26px'>github.com/maxwelldalrymple/nexus-3d · runs recorded with github.com/maxwelldalrymple/SPARC</p>")
    hold(4.5)
    END = time.time()
    cdp.send("Page.stopScreencast"); pg.wait_for_timeout(300)
    b.close()

# per-frame durations from capture timestamps
lines = []
for i, (f, t) in enumerate(frames):
    d = (frames[i + 1][1] - t) if i + 1 < len(frames) else max(0.1, END - t)
    lines += [f"file '{f}'", f"duration {d:.4f}"]
lines.append(f"file '{frames[-1][0]}'")
(OUT / "list.txt").write_text("\n".join(lines) + "\n")
print(len(frames), "frames", round(frames[-1][1] - frames[0][1], 1), "s")
