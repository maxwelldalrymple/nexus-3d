"""Record the README demo (docs/demo.mp4, 1080p): a captioned tour of everything in docs/DEMO-CHECKLIST.md.

    uv run --with playwright python tools/record_demo.py WORKDIR [--sparc ../SPARC] [--only runs,camera]
    uv run --with playwright python tools/record_demo.py WORKDIR --join      # chapters -> WORKDIR/demo.mp4

Works on a scratch copy of the viewer and of SPARC (runs linked in), so building a network and saving a layout leave
nothing behind. Each chapter is its own take, encoded as soon as it ends (WORKDIR/<chapter>.mp4), with a log of when
each checklist line is on screen (WORKDIR/<chapter>.json). Needs Google Chrome, ffmpeg and a SPARC checkout with runs.
System-drawn pop-ups (drop-down lists, colour pickers, confirmations) don't reach Chrome's screencast, so the
recorder draws the real options beside the control while the control itself is changed.
"""
import argparse
import base64
import json
import shutil
import subprocess
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

ap = argparse.ArgumentParser()
ap.add_argument("work", type=Path)
ap.add_argument("--sparc", type=Path, default=Path(__file__).resolve().parents[2] / "SPARC")
ap.add_argument("--only", default="")
ap.add_argument("--join", action="store_true")
ap.add_argument("--port", type=int, default=8791)
A = ap.parse_args()
HERE = Path(__file__).resolve().parents[1]
WORK = A.work.resolve(); WORK.mkdir(parents=True, exist_ok=True)
SKIP_RUNS = ("b13-", "nexus-demo")
BASE, W, H = f"http://localhost:{A.port}", 1536, 864
SCALE = 1.25  # page pixels -> recorded pixels: 1920 x 1080


def stage():
    """A throw-away copy: viewer + layouts, and a SPARC folder whose runs are links to the real ones."""
    v, s = WORK / "stage/viewer", WORK / "stage/SPARC"
    shutil.rmtree(WORK / "stage", ignore_errors=True)
    v.mkdir(parents=True); (s / "runs").mkdir(parents=True)
    for d in ("viewer", "layouts"):
        shutil.copytree(HERE / d, v / d)
    shutil.copy(HERE / "serve.py", v)
    shutil.copytree(A.sparc / "sparc", s / "sparc", ignore=shutil.ignore_patterns("__pycache__"))
    for d in (".venv", "data"):
        (s / d).symlink_to((A.sparc / d).resolve())
    names = [r for r in json.loads((A.sparc / "runs/index.json").read_text()) if not r.startswith(SKIP_RUNS)]
    for r in names:
        (s / "runs" / r).symlink_to((A.sparc / "runs" / r).resolve())
    (s / "runs/index.json").write_text(json.dumps(names))
    return v, s


OVERLAY = r"""
() => {
  const css = document.createElement('style');
  css.textContent = `
  #d-cap{position:fixed;left:50%;bottom:84px;transform:translateX(-50%);z-index:99999;text-align:center;white-space:nowrap;
    background:rgba(12,14,20,.92);border:1px solid rgba(255,255,255,.16);border-radius:16px;padding:13px 24px;
    font:600 22px/1.3 Inter,system-ui,sans-serif;color:#f1f3f5;box-shadow:0 10px 36px rgba(0,0,0,.5)}
  #d-cap kbd{display:inline-block;margin:0 3px;vertical-align:2px;font:700 17px/1 ui-monospace,Menlo,monospace;background:#2b3240;
    border:1px solid #4a5468;border-bottom-width:4px;border-radius:8px;padding:6px 11px;color:#fff}
  #d-step{position:fixed;left:50%;bottom:136px;transform:translateX(-50%);z-index:99999;font:700 15px Inter,system-ui,sans-serif;
    letter-spacing:.14em;text-transform:uppercase;color:#74c0fc;text-shadow:0 2px 8px #000}
  #d-card{position:fixed;inset:0;z-index:99998;display:flex;flex-direction:column;align-items:center;justify-content:center;pointer-events:none;
    background:rgba(9,10,14,.9);color:#f1f3f5;font-family:Inter,system-ui,sans-serif;text-align:center}
  #d-card h1{font-size:84px;margin:0} #d-card h2{font-size:70px;margin:0} #d-card p{font-size:32px;color:#ced4da;margin:18px 0 0}
  #d-card code{font:500 30px ui-monospace,Menlo,monospace;background:#1c2230;border:1px solid #343c4e;padding:12px 20px;border-radius:12px}
  #d-card .small{font-size:24px;color:#868e96}
  #d-pop{position:fixed;z-index:99997;pointer-events:none;background:#1b202b;border:1px solid #4a5468;border-radius:10px;padding:6px;
    font:500 13px/1.5 Inter,system-ui,sans-serif;color:#e9ecef;box-shadow:0 12px 34px rgba(0,0,0,.6);min-width:180px}
  #d-pop div{padding:3px 14px;border-radius:6px;white-space:nowrap} #d-pop .on{background:#3b82f6;color:#fff}
  #d-pop i{display:inline-block;width:34px;height:20px;border-radius:5px;vertical-align:-4px;margin-right:10px}
  #d-cur{position:fixed;z-index:100000;width:30px;height:30px;margin:-4px 0 0 -4px;pointer-events:none;
    background:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path d='M3 2l7 19 2.5-7.5L20 11z' fill='white' stroke='black' stroke-width='1.4'/></svg>") no-repeat}
  #d-cur.down::after{content:'';position:absolute;left:-15px;top:-15px;width:40px;height:40px;border-radius:50%;border:4px solid #4dabf7}
  #d-cur.right::after{border-color:#ffd43b}`;
  document.head.appendChild(css);
  for (const id of ['d-cap','d-step','d-card','d-pop','d-cur']) { const d=document.createElement('div'); d.id=id; d.hidden = id!=='d-cur'; document.body.appendChild(d); }
  for (const id of ['d-card']) document.getElementById(id).style.display='none';
  const c=document.getElementById('d-cur'); c.style.left='768px'; c.style.top='496px';
  addEventListener('mousemove', e=>{c.style.left=e.clientX+'px'; c.style.top=e.clientY+'px';}, true);
  addEventListener('mousedown', e=>{c.classList.add('down'); c.classList.toggle('right', e.button===2||e.shiftKey);}, true);
  addEventListener('mouseup', ()=>c.classList.remove('down'), true);
  addEventListener('contextmenu', e=>e.preventDefault(), true);
  for (const i of document.querySelectorAll('input[type=number]')) i.addEventListener('keydown', e=>e.stopPropagation());
}
"""
# read-only window into the page's scene, so the script knows where boxes and "+" ghosts are on screen
HOOK = """
;window.__nexus = {
  at(o) { const v = new THREE.Vector3(); new THREE.Box3().setFromObject(o).getCenter(v); v.project(camera);
    return [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight]; },
  boxAt: (i) => window.__nexus.at(boxes[i].state.pickMesh),
  ghosts: () => ghosts.children.map((g) => ({ ...g.children[2].userData.ghost, at: window.__nexus.at(g.children[1]) })),
  lit: () => !!pickedGhost, n: () => boxes.length, sel: () => boxes.indexOf(selected), focused: () => focused,
  spinning: () => !!selected?.spin, turned: () => !!selected?.turned, time: () => time, playing: () => playing,
  cam: () => camera.position.toArray().concat(controls.target.toArray()),
};
"""


class Take:
    def __init__(self, browser, name, run="sparc-3"):
        self.name, self.items, self.frames = name, [], []
        self.dir = WORK / f"f_{name}"
        shutil.rmtree(self.dir, ignore_errors=True); self.dir.mkdir()
        self.ctx = browser.new_context(viewport={"width": W, "height": H}, device_scale_factor=SCALE)
        self.pg = pg = self.ctx.new_page()
        self.errors = []
        pg.on("pageerror", lambda e: self.errors.append(str(e)))
        pg.on("dialog", lambda d: (self.errors.append("DIALOG " + d.message) if not self.ok_dialog else None, d.accept()))
        self.ok_dialog = False
        pg.route("**/js/main.js", lambda r: r.fulfill(response=(x := r.fetch()), body=x.text() + HOOK))
        pg.goto(f"{BASE}/viewer/?run={run}"); pg.wait_for_timeout(4000)
        pg.click("#frame-all"); pg.wait_for_timeout(1800)
        pg.evaluate(OVERLAY)
        self.mouse = [768.0, 496.0]
        self.cdp = self.ctx.new_cdp_session(pg)
        self.last = 0

        def on_frame(ev):
            ts = ev["metadata"]["timestamp"]
            if ts - self.last >= 0.030:  # at most ~30 a second
                f = self.dir / f"f{len(self.frames):05d}.jpg"
                f.write_bytes(base64.b64decode(ev["data"])); self.frames.append([f.name, ts]); self.last = ts
            try:
                self.cdp.send("Page.screencastFrameAck", {"sessionId": ev["sessionId"]})
            except Exception:
                pass  # the take is closing
        self.cdp.on("Page.screencastFrame", on_frame)
        self.cdp.send("Page.startScreencast", {"format": "jpeg", "quality": 95, "maxWidth": 1920, "maxHeight": 1080, "everyNthFrame": 1})

    # -- output
    def finish(self):
        self.hold(0.3); end = time.time()
        self.cdp.send("Page.stopScreencast"); self.pg.wait_for_timeout(200); self.ctx.close()
        t0, lines = self.frames[0][1], []
        for i, (f, t) in enumerate(self.frames):
            nxt = self.frames[i + 1][1] if i + 1 < len(self.frames) else max(t + 0.1, end)
            lines += [f"file '{f}'", f"duration {nxt - t:.4f}"]
        lines.append(f"file '{self.frames[-1][0]}'")
        (self.dir / "list.txt").write_text("\n".join(lines))
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", "list.txt", "-vf",
                        "fps=30,format=yuv420p", "-c:v", "libx264", "-preset", "slow", "-crf", "17", "-video_track_timescale",
                        "30000", "-movflags", "+faststart", str(WORK / f"{self.name}.mp4")], cwd=self.dir, check=True)
        dims = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "stream=width,height", "-of", "csv=p=0", str(WORK / f"{self.name}.mp4")], capture_output=True, text=True).stdout.strip()
        self.check(dims == "1920,1080", f"recorded at {dims}")
        (WORK / f"{self.name}.json").write_text(json.dumps({"items": [[n, round(t - t0, 2)] for n, t in self.items],
                                                            "errors": self.errors, "seconds": round(end - t0, 1)}))
        shutil.rmtree(self.dir)
        print(f"{self.name}: {end - t0:.0f} s, {len(self.items)} items, {len(self.frames)} frames, errors: {self.errors}", flush=True)

    # -- narration
    def ev(self, js, *a): return self.pg.evaluate(js, *a)
    def hold(self, s): self.pg.wait_for_timeout(int(s * 1000))

    def cap(self, html, step=None):
        self.ev("h => { const c=document.getElementById('d-cap'); c.innerHTML=h; c.hidden=!h; }", html)
        if step is not None: self.ev("h => { const c=document.getElementById('d-step'); c.textContent=h; c.hidden=!h; }", step)

    def card(self, html, sec=0):
        self.ev("h => { const c=document.getElementById('d-card'); c.innerHTML=h; c.hidden=!h; c.style.display=h?'flex':'none'; document.getElementById('d-cur').style.display=h?'none':''; }", html)
        self.check(self.ev("() => { const r=document.getElementById('d-card').getBoundingClientRect(); return r.height > 100; }") == bool(html), "card showing")
        if sec: self.hold(sec); self.card("")

    def item(self, name, hold=1.1):
        """This checklist line is on screen now."""
        self.hold(hold * 0.7); self.items.append([name, time.time()]); self.hold(hold * 0.3)

    def check(self, cond, what):
        if not cond: raise AssertionError(f"{self.name}: {what}")

    # -- mouse and keys
    def glide(self, x1, y1, sec=0.45, button=None):
        pg = self.pg; x0, y0 = self.mouse
        pg.mouse.move(x0, y0)
        if button: pg.mouse.down(button=button)
        t = time.time()
        while True:
            k = min(1.0, (time.time() - t) / sec); e = k * k * (3 - 2 * k)
            pg.mouse.move(x0 + (x1 - x0) * e, y0 + (y1 - y0) * e)
            if k >= 1: break
            pg.wait_for_timeout(12)
        if button: pg.mouse.up(button=button)
        self.mouse[:] = [x1, y1]

    def loc(self, sel): return self.pg.locator(sel).first

    def centre(self, sel):
        self.loc(sel).scroll_into_view_if_needed(timeout=4000); self.ev("() => { for (const e of document.querySelectorAll('#sidebar, #sidebar *')) if (e.scrollLeft) e.scrollLeft = 0; }"); b = self.loc(sel).bounding_box()
        return b["x"] + b["width"] / 2, b["y"] + b["height"] / 2

    def click(self, sel, after=0.35, sec=0.4):
        x, y = self.centre(sel); self.glide(x, y, sec); self.pg.mouse.click(x, y, delay=50); self.hold(after)

    def click_at(self, x, y, after=0.4, sec=0.45): self.glide(x, y, sec); self.pg.mouse.click(x, y, delay=50); self.hold(after)

    def switch(self, id_, on):  # a checkbox, by its visible switch
        if self.pg.is_checked(f"#{id_}") != on:
            self.click(f"label:has(#{id_})" if self.pg.locator(f"label:has(#{id_})").count() else f"#{id_}", after=0.2)
        if self.pg.is_checked(f"#{id_}") != on: self.pg.locator(f"#{id_}").set_checked(on, force=True)
        self.check(self.pg.is_checked(f"#{id_}") == on, id_)

    def press(self, code): self.ev("() => document.activeElement && document.activeElement.blur()"); self.pg.keyboard.press(code)
    def key(self, code, after=0.8): self.press(code); self.hold(after)

    def type(self, sel, text, after=0.2):
        self.click(sel, after=0.1); self.loc(sel).select_text() if self.loc(sel).input_value() else None
        self.pg.keyboard.type(text, delay=45); self.hold(after)

    def slide(self, sel, to, sec=0.9):
        self.loc(sel).scroll_into_view_if_needed(); b = self.loc(sel).bounding_box()
        v, lo, hi = self.ev("s => { const e=document.querySelector(s); return [+e.value,+e.min||0,+e.max]; }", sel)
        px = lambda f: b["x"] + 8 + (b["width"] - 16) * f
        y = b["y"] + b["height"] / 2
        self.glide(px((v - lo) / (hi - lo or 1)), y, 0.3); self.glide(px(to), y, sec, button="left"); self.hold(0.2)

    def popup(self, sel, rows, on):
        b = self.loc(sel).bounding_box()
        self.ev("""([x,y,h,rows,on]) => { const p=document.getElementById('d-pop'); p.innerHTML='';
          rows.forEach((r,i)=>{ const d=document.createElement('div'); if (r.startsWith('#')&&r.length===7) { const c=document.createElement('i'); c.style.background=r; d.append(c); }
            d.append(r); d.className=i===on?'on':''; p.append(d); }); p.hidden=false;
          const ph=p.offsetHeight; p.style.left=Math.min(x, innerWidth-p.offsetWidth-10)+'px';
          p.style.top=(y+h+6+ph>innerHeight-10 ? Math.max(10,y-ph-6) : y+h+6)+'px'; }""", [b["x"], b["y"], b["height"], rows, on])

    def unpop(self): self.ev("() => { document.getElementById('d-pop').hidden=true; }")

    def pick(self, sel, label, look=0.9, each=False):
        """Choose from a drop-down, drawing its real options."""
        x, y = self.centre(sel); self.glide(x, y, 0.4); self.hold(0.15)
        opts = self.ev("s => [...document.querySelector(s).options].map(o=>o.textContent.trim())", sel)
        cur = self.ev("s => document.querySelector(s).selectedIndex", sel)
        k = opts.index(label); self.popup(sel, opts, cur); self.hold(look * 0.6)
        step = 1 if k >= cur else -1
        for i in range(cur, k + step, step): self.popup(sel, opts, i); self.hold(0.06)
        self.hold(look * 0.4); self.loc(sel).select_option(index=k); self.unpop(); self.hold(0.4)

    def colour(self, sel, hexes, pick):
        x, y = self.centre(sel); self.glide(x, y, 0.4); self.popup(sel, hexes, hexes.index(pick)); self.hold(0.9)
        self.ev("([s,v]) => { const e=document.querySelector(s); e.value=v; for (const t of ['input','change']) e.dispatchEvent(new Event(t,{bubbles:true})); }", [sel, pick])
        self.unpop(); self.hold(0.3)

    # -- the viewer
    def nx(self, expr): return self.ev(f"() => window.__nexus.{expr}")
    def rest(self): self.glide(448, 720, 0.35)

    def enter(self, i=0):
        x, y = self.nx(f"boxAt({i})")
        for dx, dy in ((0, 0), (-60, 40), (60, -50), (-110, -60), (110, 60)):  # a neighbouring box or "+" may be in front
            self.click_at(x + dx, y + dy, after=0.9)
            if self.nx("focused()") and self.nx("sel()") == i: break
            x, y = self.nx(f"boxAt({i})")
        self.check(self.nx("focused()") and self.nx("sel()") == i, f"enter box {i}")

    def zoom(self, n):
        self.glide(688, 416, 0.3)
        for _ in range(abs(n)): self.pg.mouse.wheel(0, -120 if n > 0 else 120); self.hold(0.06)
        self.hold(0.4)

    def start_in(self, frame=None, zoom=2):
        self.enter(0)
        if zoom: self.zoom(zoom)
        if frame is not None: self.frame(frame)

    def frame(self, v):  # (jumping pauses playback)
        self.ev("v => { const f=document.getElementById('frame'); f.value=v; f.dispatchEvent(new Event('input',{bubbles:true})); }", v)

    def play(self, on=True):
        if self.nx("playing()") != on: self.press("Space")
        self.hold(0.1)

    def speed(self, label):
        self.click("#speed-btn", after=0.6); self.click(f'#speed-menu button:text-is("{label}")', after=0.3)
        self.check(self.pg.inner_text("#speed-btn").strip() == label, f"speed {label}")

    def rail(self, label): self.click(f'#rail button:has-text("{label}")', after=0.5)
    def close_panel(self): self.click("#panel-head button", after=0.3)
    def chips(self, box): return self.pg.locator(f"#{box} .chip").count()


CH = {}
def chapter(f): CH[f.__name__] = f; return f


@chapter
def runs(t):
    t.card("<h1>NEXUS-3D</h1><p>See inside a neural network whose neurons live and move in 3D</p><p class='small'>The complete tour · recorded from real SPARC training runs</p>", 4)
    S = "Runs and boxes"
    t.cap("Click a box to step inside it", S); t.item("Click a box to step in", 0.6); t.enter(0); t.hold(0.8)
    t.cap("The <b>Run</b> menu lists every recorded run", S)
    t.pick("#run", "sparc-2", look=2.6); t.items.append(["Run menu open", time.time() - 1.2]); t.hold(1.6)
    t.item("Pick another run", 1.0)
    t.cap("Any run, any data set: here photos instead of digits", S); t.pick("#run", "sparc-5-cifar10", look=1.4); t.hold(1.6)
    t.item("Pick a run of a different data set", 1.6)
    t.pick("#run", "sparc-3", look=0.8); t.hold(1.2)
    t.cap("Click empty space, or press <kbd>Esc</kbd>, to step back out", S)
    t.click("#frame-all", after=1.2); t.click_at(304, 240, after=0.6); t.check(not t.nx("focused()"), "stepped out"); t.item("Click empty space to step out", 1.2)
    t.enter(0); t.key("Escape", 0.5); t.check(not t.nx("focused()"), "esc"); t.item("Esc steps out", 1.2)
    t.click("#frame-all", after=1.2)
    t.cap("Move near a box: <b>+</b> slots fade in around it", S)
    g = next(x for x in t.nx("ghosts()") if x["row"] == 0 and x["col"] == 1 and x["level"] == 0)["at"]
    t.glide(g[0] + 60, g[1] + 40, 0.8); t.glide(g[0], g[1], 0.5); t.item("Ghosts fade in", 1.6)
    t.hold(0.8)
    t.cap("Click a <b>+</b> to light it up, double-click to add a box there", S)
    t.pg.mouse.click(*g, delay=50); t.hold(0.4); t.check(t.nx("lit()"), "ghost lit"); t.item("Click a ghost: it lights up", 1.4)
    t.hold(0.6); t.pg.mouse.dblclick(*g, delay=40); t.hold(2.2); t.check(t.nx("n()") == 2, "second box"); t.item("Double-click a ghost adds a box", 1.2)
    t.cap("Give the new box its own run", S); t.pick("#run", "sparc-8-mnist", look=1.2); t.hold(1.8); t.item("Second box, different run", 1.0)
    t.cap("Each box keeps its own settings, speed and place in time", S)
    t.frame(30); t.speed("0.25×"); t.play(True); t.hold(0.5); t.click("#frame-all", after=1.4)
    t.enter(0); t.frame(400); t.speed("4×"); t.item("Switch boxes: Box 1 of 2", 1.4)
    a = t.pg.inner_text("#speed-btn"); t.click("#frame-all", after=1.3); t.enter(1); b = t.pg.inner_text("#speed-btn")
    t.check(a != b, "own speed"); t.item("Each box keeps its own speed and position", 1.6); t.play(False)
    t.cap("<b>Remove</b> takes the selected box away", S); t.click("#remove-box", after=1.0); t.check(t.nx("n()") == 1, "removed"); t.click("#frame-all", after=1.2); t.item("Remove a box", 1.2)
    t.cap("<b>Reset</b> starts over: it asks first, then clears every box and setting", S)
    x, y = t.centre("#reset-space"); t.glide(x, y, 0.5)
    t.popup("#reset-space", ["Start over? Every box and its settings are cleared", "and you're back to the starting view.", "Saved layouts are kept.", "OK"], 3); t.item("Reset, with its confirmation", 2.2); t.unpop()
    t.ok_dialog = True; t.pg.mouse.click(x, y); t.hold(2.6); t.ok_dialog = False; t.check(t.nx("n()") == 1, "reset"); t.item("After Reset", 1.4)


@chapter
def camera(t):
    S = "Camera"; t.start_in(400, zoom=0)
    t.cap("Drag to orbit", S); t.glide(608, 384); t.glide(864, 448, 1.2, "left"); t.item("Drag to orbit", 0.4); t.glide(656, 336, 1.0, "left")
    t.cap("Scroll to zoom", S); t.zoom(4); t.item("Scroll to zoom", 0.6); t.zoom(-4)
    t.cap("Right-drag, or <kbd>Shift</kbd>-drag, to pan", S); c = t.nx("cam()"); t.glide(640, 400); t.glide(700, 380, 1.2, "right"); t.check(t.nx("cam()") != c, "pan"); t.item("Right-drag pan", 0.6)
    t.pg.keyboard.down("Shift"); t.glide(640, 400, 1.2, "left"); t.pg.keyboard.up("Shift"); t.item("Shift-drag pan", 0.6)
    t.cap("Double-click a box to centre on it", S); x, y = t.nx("boxAt(0)"); t.glide(x, y); t.pg.mouse.dblclick(x, y, delay=40); t.hold(1.0); t.item("Double-click centres the box", 0.8)
    t.cap("<b>View all</b> takes in every box", S); t.click("#frame-all", after=1.3); t.item("View all", 0.8)
    t.enter(0)
    b = t.loc("#axis-gizmo").bounding_box(); cx, cy = b["x"] + b["width"] / 2, b["y"] + b["height"] / 2; r = b["width"] * 34 / 96
    t.cap("The corner axes: click <b>X</b>, <b>Y</b> or <b>Z</b> to look straight along it", S)
    # start square on, then work around: the camera turns the balls, so click, then come back by the one that's now Z
    t.click_at(cx + r, cy, after=1.5); t.item("Gizmo: X", 0.7)
    t.click_at(cx, cy - r, after=1.5); t.item("Gizmo: Y", 0.7)
    t.click_at(cx - r, cy, after=1.5); t.item("Gizmo: Z", 0.7)
    t.cap("…the plain rings look from the other side", S); t.click_at(cx - r, cy, after=1.5); t.item("Gizmo: plain ring (other side)", 0.8)
    t.cap("Drag the corner axes to turn the view freely", S); t.glide(cx, cy); t.glide(cx + 34, cy + 22, 0.9, "left"); t.item("Gizmo: drag to turn", 0.6); t.glide(cx - 30, cy - 10, 0.9, "left")
    t.click("#frame-all", after=1.3); t.enter(0)
    t.cap("Double-click a ball to spin the box about that axis", S); t.glide(cx, cy)
    t.pg.mouse.dblclick(cx, cy, delay=40); t.hold(1.6); t.check(t.nx("spinning()"), "spin"); t.item("Double-click a ball spins the box", 1.2)
    t.cap("The power bar sets the speed, from a crawl to a solid blur", S); P = "#spin-bar input"
    t.slide(P, 0.2); t.item("Spin slow", 1.2); t.slide(P, 0.62, 1.2); t.item("Spin fast", 1.4); t.slide(P, 0.95, 1.2); t.item("Spin to a blur", 1.6); t.slide(P, 0.4, 0.8)
    t.cap("<b>Stop</b> leaves it turned where it is", S); t.click('#spin-bar button:text-is("Stop")', after=0.5); t.check(not t.nx("spinning()"), "stopped"); t.item("Spin Stop", 1.2)
    t.pg.mouse.dblclick(cx, cy, delay=40); t.mouse[:] = [cx, cy]; t.hold(1.3)
    t.cap("<b>Straighten</b> turns it back to how it started", S); t.click('#spin-bar button:text-is("Straighten")', after=0.6); t.check(not t.nx("turned()"), "straight"); t.item("Spin Straighten", 1.4)


@chapter
def playback(t):
    S = "Playback"; t.start_in(0)
    t.cap("<b>Play</b>, or <kbd>Space</kbd>: neurons move and rewire while the network learns", S)
    t.click("#play", after=1.2); t.check(t.nx("playing()"), "play button"); t.item("Play button", 1.2)
    t.key("Space", 0.8); t.check(not t.nx("playing()"), "space"); t.item("Space plays and pauses", 0.5); t.key("Space", 0.5)
    t.cap("13 speeds, from 0.0001× to 10,000×", S); t.click("#speed-btn", after=0.5); t.item("Speed menu list", 1.6); t.click('#speed-menu button:text-is("0.1×")', after=0.2); t.rest(); t.item("Slow speed", 1.4)
    t.speed("10×"); t.rest(); t.item("Fast speed", 1.4); t.speed("1,000×"); t.rest(); t.item("Extreme speed", 1.2); t.speed("4×")
    t.cap("<b>Forward / Backward</b>, or <kbd>B</kbd>: watch training unwind", S); t.frame(400); t.play(True); t.click("#direction", after=0.4); t.item("Direction button", 1.2); t.rest()
    t.key("KeyB", 0.6); t.item("B key", 1.0)
    t.cap("<b>Yellow handles</b> loop just one part; <b>Full run</b> brings it all back", S)
    x, y = t.centre("#range-in"); t.glide(x, y); t.glide(x + 350, y, 0.9, "left"); x, y = t.centre("#range-out"); t.glide(x, y); t.glide(x - 450, y, 0.9, "left"); t.item("Loop handles", 1.8)
    t.click("#range-reset", after=0.4); t.item("Full run", 0.8); t.play(False)
    t.cap("Drag the timeline to any moment", S); t.slide("#frame", 0.2, 0.8); t.slide("#frame", 0.8, 1.2); t.item("Timeline drag", 0.5); t.rest()
    t.cap("<kbd>→</kbd> one frame on · <kbd>←</kbd> one frame back", S); a = t.nx("time()")
    for _ in range(6): t.key("ArrowRight", 0.16)
    b = t.nx("time()"); t.check(b > a, "step on"); t.item("Right arrow", 0.6)
    for _ in range(6): t.key("ArrowLeft", 0.16)
    t.check(t.nx("time()") < b, "step back"); t.item("Left arrow", 0.6)


@chapter
def charts(t):
    S = "Charts"; t.start_in(0); t.speed("10×"); t.rest(); t.play(True)
    t.cap("The network's answer, how sure it is, and whether it's right", S); t.hold(1.2); t.item("Answer and probabilities", 1.2)
    t.cap("Loss, accuracy and confidence, training and held-out", S); t.rest(); t.item("Loss, accuracy, confidence", 1.8)
    t.cap("Gradient size, weight size, connections and collisions so far", S); t.loc("#chart-edges").scroll_into_view_if_needed(); t.item("Weights, connections, collisions", 2.0); t.play(False)
    t.cap("What every colour means", S); t.ev("() => document.getElementById('colour-key').scrollIntoView({block:'center'})"); t.hold(0.4); t.item("Colour key", 1.6)
    t.cap("<b>Confusion matrix</b>: which answers it confuses (rows: right answer, columns: its answer)", S)
    t.loc("#confusion-card").scroll_into_view_if_needed(); t.hold(0.5)
    t.item("Confusion matrix", 2.4)
    t.cap("The chart button hides and shows them", S); t.click("#toggle-dashboard", after=0.8); t.item("Charts hidden", 0.8); t.click("#toggle-dashboard", after=0.8); t.item("Charts shown", 0.6)


@chapter
def view(t):
    S = "View"; t.start_in(400, zoom=0); t.glide(700, 420); t.glide(770, 435, 0.6, "left"); t.rail("View")
    def both(id_, text, name, first, keyc=None, hold=1.0):
        t.cap(text, S); t.switch(id_, first); t.item(name, hold); t.switch(id_, not first); t.hold(0.35)
    both("size-by-mass", "<b>Size by mass</b> (<kbd>M</kbd>)", "Size by mass", not t.pg.is_checked("#size-by-mass"), hold=1.3)
    t.cap("<b>Input image</b> (<kbd>I</kbd>), with or without its <b>caption</b>", S); t.switch("show-image", True); t.item("Input image", 1.2)
    t.switch("show-image-caption", True); t.item("Image caption", 1.6); t.switch("show-image-caption", False); t.switch("show-image", False)
    t.cap("<b>Answer row</b> (<kbd>O</kbd>) and <b>answer names</b> (<kbd>U</kbd>)", S); t.switch("show-outputs", True); t.switch("show-output-labels", True); t.item("Answer row and names", 1.6)
    t.switch("show-output-labels", False); t.hold(0.6); t.switch("show-outputs", False)
    both("show-exposed", "<b>Exposed nodes</b> off and on", "Exposed nodes off", False)
    both("show-hidden", "<b>Hidden nodes</b> off and on", "Hidden nodes off", False)
    both("show-labels", "<b>Node names</b> (<kbd>L</kbd>)", "Node names", True, hold=1.4)
    both("show-box-label", "<b>Box label</b>: the model and run", "Box label", True, hold=1.4)
    both("show-box-outline", "<b>Box outline</b>", "Box outline off", False)
    both("show-axes-marker", "<b>Axes at the corner</b>", "Axes off", False)


@chapter
def links_firing(t):
    S = "Links"; t.start_in(500); t.rail("Links")
    t.cap("<b>Connections</b> on and off (<kbd>C</kbd>)", S); t.switch("show-edges", True); t.item("Connections on", 1.2)
    t.cap("<b>Strongest</b>: from every link down to the few that matter", S); t.slide("#edges", 0.08, 1.4); t.item("Strongest slider", 1.2); t.slide("#edges", 1.0, 0.8); t.switch("show-edges", False)
    t.cap("Close a panel with its <b>×</b>, or by clicking its icon again", "Panels"); t.close_panel(); t.item("Panel closed with x", 0.9)
    S = "Firing"; t.rail("Firing"); t.cap("<b>Firing</b> (<kbd>F</kbd>): neurons warm up as charge builds, then flash", S); t.switch("show-firing", True); t.item("Firing", 1.4)
    t.cap("The <b>Tick</b> slider: every millisecond of one look at the image", S); t.slide("#tick", 0.1, 0.5); t.slide("#tick", 0.9, 1.6); t.item("Tick slider", 0.6); t.slide("#tick", 0.3, 0.6); t.rest()
    t.cap("<kbd>.</kbd> one tick on · <kbd>,</kbd> one tick back", S); a = t.pg.input_value("#tick")
    for _ in range(8): t.key("Period", 0.2)
    b = t.pg.input_value("#tick"); t.check(a != b, "tick on"); t.item("Tick on (.)", 0.5)
    for _ in range(8): t.key("Comma", 0.2)
    t.check(t.pg.input_value("#tick") != b, "tick back"); t.item("Tick back (,)", 0.5)
    t.cap("Play with firing on: the ticks run by themselves", S); t.play(True); t.item("Play with firing on", 3.0); t.play(False); t.switch("show-firing", False)
    t.cap("Close a panel with its <b>×</b>, or by clicking its icon again", "Panels"); t.rail("Firing"); t.item("Panel closed by its icon", 0.9)


@chapter
def rewire_physics(t):
    S = "Rewire"; t.start_in(60); t.speed("0.5×"); t.rail("Rewire"); t.cap("Connections that grow, and ones that get pruned", S); t.item("Rewire panel", 1.0)
    t.frame(60); t.play(True)
    for id_, text, n in (("show-new-links", "<b>New links</b> (<kbd>N</kbd>): white, fading", "New links alone"), ("show-pruned-links", "<b>Pruned links</b> (<kbd>P</kbd>): orchid, fading", "Pruned links alone"), ("show-rewire-nodes", "<b>Gold / orchid nodes</b> (<kbd>G</kbd>): growing, or losing a link", "Gold and orchid nodes alone")):
        t.cap(text, S); t.frame(60); t.switch(id_, True); t.rest(); t.play(True); t.item(n, 2.8); t.play(False); t.switch(id_, False)
    t.cap("All three together", S); t.frame(60); t.press("KeyN"); t.press("KeyP"); t.press("KeyG"); t.rest(); t.play(True); t.item("All three together", 2.4); t.press("KeyN"); t.press("KeyP"); t.press("KeyG"); t.play(False)
    S = "Physics"; t.rail("Physics"); t.cap("<b>Force arrows</b> (<kbd>V</kbd>): the pull on each neuron", S); t.switch("show-resultants", True); t.item("Force arrows", 1.6)
    t.cap("Five colour schemes, slow to fast", S)
    for o in t.ev("() => [...document.querySelectorAll('#arrow-scheme option')].map(o=>o.textContent.trim())")[1:]: t.pick("#arrow-scheme", o, look=0.7); t.rest(); t.item("Arrow colours: " + o, 0.9)
    t.cap("<b>Arrow length</b>: scaled to this frame, or to the whole run", S); L = t.ev("() => [...document.querySelectorAll('#arrow-length option')].map(o=>o.textContent.trim())")
    t.pick("#arrow-length", L[1], look=1.2); t.rest(); t.item("Arrow length: whole run", 1.3); t.pick("#arrow-length", L[0], look=0.6); t.switch("show-resultants", False)
    t.cap("<b>Collision flashes</b> (<kbd>K</kbd>): where neurons bump into each other", S); t.pick("#run", "sparc-13-full-physics", look=0.8); t.hold(1.8); t.click("#frame-all", after=1.2); t.zoom(2); t.press("KeyM"); t.frame(222); t.switch("show-flashes", True); t.speed("0.25×"); t.rest(); t.play(True)
    for _ in range(4): t.item("Collision flashes", 1.3)
    t.play(False)


@chapter
def slice_(t):
    S = "Slice"; t.start_in(500, zoom=0); t.rail("Slice")
    for ax, name in (("x", "Width"), ("y", "Height"), ("z", "Depth")):
        t.cap(f"<b>{name}</b>: cut it down, then move the window through the box", S); t.slide(f"#clip-size-{ax}", 0.18, 0.9); t.item(f"{name} size", 0.7)
        t.slide(f"#clip-pos-{ax}", 0.12, 0.7); t.slide(f"#clip-pos-{ax}", 0.85, 1.1); t.item(f"{name} position", 0.6); t.click("#clip-reset", after=0.5)
    t.cap("<b>Whole box</b> puts it all back", S); t.item("Whole box", 0.9)


@chapter
def nodes(t):
    S = "Nodes"; t.start_in(500); t.rail("Nodes")
    def add(txt): t.type("#hn-input", txt); t.click("#hn-add", after=0.3); t.check(not t.pg.inner_text("#hn-error").strip(), f"pick {txt}")
    t.cap("<b>Hide these</b>: here a whole layer, L1", S); add("L1"); t.item("Hide a layer", 1.4)
    t.cap("<b>Show only these</b> flips it around", S); t.pick("#hn-mode", "Show only these", look=1.0); t.item("Show only these", 1.6)
    t.click("#hn-clear", after=0.3)
    for txt, text, n in (("EM0", "One node, by name", "Pick one node"), ("L1-3", "A range of layers", "Pick a layer range"), ("L2 row 0", "A row of a layer", "Pick a row"), ("L2 col 3", "A column of a layer", "Pick a column"), ("answers", "The answer row", "Pick the answers")):
        t.cap(text + f": <b>{txt}</b>", S)
        if txt == "answers": t.press("KeyO")
        add(txt); t.item(n, 1.3); t.click("#hn-clear", after=0.2)
    t.press("KeyO")
    t.cap("Click a pick to switch it off and on; its × removes it", S); add("L1"); add("L3"); n = t.chips("hn-picks"); t.hold(0.5)
    b = t.loc("#hn-picks .chip").bounding_box(); t.click_at(b["x"] + 14, b["y"] + b["height"] / 2, after=0.2); t.check(t.pg.locator("#hn-picks .chip.off").count() == 1, "pick off"); t.item("Switch a pick off", 1.1)
    t.click("#hn-picks .chip button", after=0.3); t.check(t.chips("hn-picks") == n - 1, "pick removed"); t.item("Remove one pick", 0.9); t.click("#hn-clear", after=0.3); t.item("Clear all picks", 0.6)
    t.pick("#hn-mode", "Hide these", look=0.4)
    S = "Colours"; cols = ["#ff8a3d", "#e64980", "#40c057", "#fab005", "#22b8cf"]
    t.cap("<b>Colour</b> any nodes: choose a colour…", S); t.colour("#nc-color", cols, "#40c057"); t.type("#nc-input", "L0"); t.click("#nc-add", after=0.3); t.item("Choose a colour, colour a layer", 1.4)
    t.colour("#nc-color", cols, "#e64980"); t.type("#nc-input", "L2"); t.click("#nc-add", after=0.4)
    t.cap("…change it later…", S); t.colour("#nc-entries .chip input", cols, "#fab005"); t.item("Recolour an entry", 1.2)
    t.cap("…remove one, or clear them all", S); k = t.chips("nc-entries"); t.click("#nc-entries .chip button", after=0.3); t.check(t.chips("nc-entries") == k - 1, "colour removed"); t.item("Remove one colour", 1.0); t.click("#nc-clear", after=0.3); t.item("Clear colours", 0.8)


@chapter
def groups(t):
    S = "Groups"; t.start_in(500); t.rail("Groups")
    def add(txt): t.type("#cc-input", txt, 0.1); t.click("#cc-add", after=0.25, sec=0.25); t.check(not t.pg.inner_text("#cc-error").strip(), f"group {txt}")
    G = lambda: t.pg.locator("#cc-groups .cc-group").count()
    t.cap("One name draws that neuron's connections", S); add("HE1"); t.item("One name", 1.4)
    t.cap("<kbd>↓</kbd> lists every node name", S); t.click("#cc-input", after=0.2); t.pg.keyboard.press("ArrowDown"); ids = t.ev("() => [...document.querySelectorAll('#node-ids option')].slice(0,14).map(o=>o.value)"); t.popup("#cc-input", ids, 0); t.item("Down arrow lists names", 1.6); t.unpop(); t.pg.keyboard.press("Escape"); t.enter(0) if not t.nx("focused()") else None
    t.cap("Two names: a line and its distance", S); t.click("#cc-new-group", after=0.2); add("EA0"); add("EY0"); t.item("A pair with its distance", 1.4)
    t.cap("Three or more: a shape", S); t.click("#cc-new-group", after=0.2)
    for n in ("HA1", "HF1", "HK1", "HP1"): add(n)
    t.item("A shape", 1.4); t.check(G() == 3, "three groups")
    t.cap("Click an earlier group to add to it", S); x = t.loc("#cc-groups .cc-group >> nth=1").bounding_box(); t.click_at(x["x"] + x["width"] - 60, x["y"] + 14, after=0.3); add("HZ1"); t.item("Add to an earlier group", 1.2)
    t.cap("Click a group's dot to change its colour", S); t.colour("#cc-groups .cc-group input[type=color]", ["#ffd43b", "#ff6b6b", "#4dabf7", "#51cf66"], "#ff6b6b"); t.item("Change a group's colour", 1.2)
    t.cap("<b>Lines only</b>, or <b>nodes only</b>", S); t.pick("#cc-show", "Lines only", look=0.9); t.item("Lines only", 1.1); t.pick("#cc-show", "Nodes only", look=0.6); t.item("Nodes only", 1.1); t.pick("#cc-show", "Lines + nodes", look=0.4)
    t.cap("<b>Distances</b> off and on", S); t.switch("cc-distances", False); t.item("Distances off", 1.1); t.switch("cc-distances", True); t.item("Distances on", 0.7)
    t.cap("Colour by movement: apart or closer, <b>strict</b>…", S); t.pick("#cc-colour", "Apart / closer (strict)", look=0.9); t.frame(30); t.speed("0.5×"); t.rest(); t.play(True); t.item("Apart / closer strict", 2.6)
    t.cap("…or <b>dynamic</b>", S); t.pick("#cc-colour", "Apart / closer (dynamic)", look=0.6); t.frame(30); t.rest(); t.play(True); t.item("Apart / closer dynamic", 2.6); t.play(False); t.pick("#cc-colour", "Group colour", look=0.4)
    t.cap("Remove a name, a group, or everything", S); t.click("#cc-groups .cc-group >> nth=2 >> .chip button", after=0.4); t.item("Remove a name", 0.9)
    t.click("#cc-groups .cc-group >> nth=0 >> .cc-group-head button", after=0.4); t.check(G() == 2, "group removed"); t.item("Remove a group", 0.9); t.click("#cc-clear", after=0.5); t.item("Clear all groups", 0.9)


@chapter
def build(t):
    S = "Build"; t.start_in(500); t.rail("Build")
    L = lambda: t.pg.locator("#vs-layers .vs-layer").count()
    t.cap("Design a network: how many layers, and their <b>rows × columns</b>", S); t.type("#vs-hidden", "2"); t.type("#vs-hidden-rows", "5"); t.type("#vs-hidden-cols", "5"); t.click("#vs-apply", after=0.5); t.item("Layer counts, rows and columns, Set layers", 1.0); n = L()
    t.cap("<b>Add a layer</b>, edit any one, remove one", S); t.click("#vs-add-layer", after=0.4); t.check(L() == n + 1, "layer added"); t.item("Add a layer", 0.8)
    t.pick("#vs-layers .vs-layer:last-child select", "Hidden", look=0.6) if t.ev("() => document.querySelector('#vs-layers .vs-layer:last-child select').value") == "exposed" else t.pick("#vs-layers .vs-layer:last-child select", "Exposed", look=0.6)
    t.type("#vs-layers .vs-layer:last-child input", "4"); t.item("Edit a layer", 0.8); t.click("#vs-layers .vs-layer:last-child button", after=0.4); t.check(L() == n, "layer removed"); t.item("Remove a layer", 0.8)
    t.cap("<b>Output row</b>: the ten answers", S); t.switch("vs-outputs", False); t.item("Output row off", 0.9); t.switch("vs-outputs", True)
    t.cap("<b>Space</b>: its size and padding on every axis; the spacing updates live", S); s0 = t.pg.inner_text("#vs-spacing")
    for ax, v in (("bx", .3), ("by", .24), ("bz", .24)): t.slide("#vs-" + ax, v, 0.6)
    t.item("Size x, y, z", 0.6)
    for ax, v in (("px", .15), ("py", .13), ("pz", .13)): t.slide("#vs-" + ax, v, 0.6)
    t.check(t.pg.inner_text("#vs-spacing") != s0, "spacing live"); t.item("Padding and live spacing", 1.0)
    t.cap("<b>Neurons</b>: lifelike, simple spiking or smooth", S); t.pick("#vs-neuron", "Simple spiking", look=1.2); t.item("Neuron types", 0.5); t.pick("#vs-neuron", "Smooth (relu)", look=0.5); t.pick("#vs-neuron", "Lifelike", look=0.4)
    t.cap("<b>Training</b>: a quick test, full training, or one digit", S); D = t.ev("() => [...document.querySelectorAll('#vs-data option')].map(o=>o.textContent.trim())"); t.pick("#vs-data", D[1], look=1.4); t.item("Training choices", 0.5); t.pick("#vs-data", D[2], look=0.6)
    t.cap("Choose the <b>digit</b>; <b>Learn</b> off means physics only", S); t.pick("#vs-digit", "7", look=1.0); t.item("Choose the digit", 0.5); t.switch("vs-train", False); t.item("Learn off", 0.8); t.switch("vs-train", True)
    t.cap("Learning rate, frames, bounciness, drag and starting wiring", S)
    for k, v in (("lr", "0.02"), ("frames", "200"), ("restitution", "0.9"), ("drag", "0.04"), ("density", "0.3")): t.type("#vs-" + k, v, 0.15)
    t.item("Learning rate, frames, bounciness, drag, wiring", 0.8)
    t.cap("Rewiring, personal space, signal falloff, seed and a name", S); t.switch("vs-rewire", False); t.hold(0.4); t.switch("vs-rewire", True)
    for k, v in (("repulsion", "2500"), ("falloff", "250"), ("seed", "7"), ("name", "my-first-network")): t.type("#vs-" + k, v, 0.15)
    t.item("Rewire, personal space, falloff, seed, name", 0.9)
    t.cap("<b>Build &amp; run</b>: SPARC trains it, live", S); t.click("#vs-build", after=0.6); t.item("Build and run", 0.8)
    for _ in range(240):
        t.hold(0.5)
        if t.pg.input_value("#run") == "my-first-network": break
    t.check(t.pg.input_value("#run") == "my-first-network", "built run opened: " + t.pg.inner_text("#vs-status")[:200])
    t.cap("…and it opens here", S); t.hold(0.8); t.frame(0); t.rest(); t.play(True); t.item("The new run opens", 3.0); t.play(False); t.close_panel()
    t.cap("It's in the Run menu from now on", S); opts = t.ev("() => [...document.querySelectorAll('#run option')].map(o=>o.textContent.trim())"); t.check("my-first-network" in opts, "in run menu")
    x, y = t.centre("#run"); t.glide(x, y); t.popup("#run", opts, opts.index("my-first-network")); t.item("New run in the Run menu", 1.8); t.unpop()


@chapter
def layouts(t):
    S = "Layouts"; t.start_in(300); t.press("KeyC"); t.press("KeyV"); t.hold(0.5)
    t.cap("<b>Layouts</b> save your boxes, runs, settings and place in time", S); t.click("#layouts-btn", after=0.5); t.type("#layout-name", "My view", 0.2); t.click("#layout-save", after=0.8); t.check("Saved" in t.pg.inner_text("#layout-status"), "saved"); t.item("Save a layout", 1.2)
    t.click_at(448, 560, after=0.4)
    if not t.nx("focused()"): t.enter(0)
    t.cap("Change things…", S); t.press("KeyC"); t.press("KeyV"); t.frame(0); t.hold(0.9)
    t.cap("…and load it back, in the standard view", S); t.click("#layouts-btn", after=0.6); t.click('.layout-row:has-text("My view") button:text-is("Load")', after=1.8)
    t.check(t.pg.is_checked("#show-edges") and t.pg.is_checked("#show-resultants"), "settings back"); t.item("Settings come back", 1.4)
    t.cap("A layout can hold several runs side by side", S); t.click('.layout-row:has-text("nice") button:text-is("Load")', after=2.4); t.check(t.nx("n()") == 2, "two boxes"); t.item("Load a two-run layout", 1.4)
    t.cap("<b>×</b> deletes a saved layout, after asking", S); sel = '.layout-row:has-text("My view") button.icon'; x, y = t.centre(sel); t.glide(x, y); t.popup(sel, ['Delete the saved layout "My view"?', "OK"], 1); t.item("Delete a layout", 1.6); t.unpop()
    t.ok_dialog = True; t.pg.mouse.click(x, y); t.hold(1.0); t.ok_dialog = False; t.check("Deleted" in t.pg.inner_text("#layout-status"), "deleted"); t.item("Layout deleted", 1.0)
    t.click_at(336, 240, after=0.5); t.click("#frame-all", after=1.2); t.enter(0)
    S = "Help"; t.cap("Hover any control: a tooltip explains it", S)
    for sel in ("#direction", "#speed-btn", "#stats", "#rail button:has-text('Physics')"): x, y = t.centre(sel); t.glide(x, y, 0.5); t.item("Tooltip " + sel, 1.7)
    t.cap("", ""); t.card("<h1>NEXUS-3D</h1><p>Run it locally:</p><p><code>python serve.py --sparc ../SPARC</code></p><p>then open <b>localhost:8770/viewer/</b></p><p class='small' style='margin-top:40px'>github.com/maxwelldalrymple/nexus-3d</p>", 4.5)


if A.join:
    names = [c for c in CH if (WORK / f"{c}.mp4").exists()]
    if len(names) < len(CH): sys.exit(f"missing chapters: {set(CH) - set(names)}")
    (WORK / "join.txt").write_text("".join(f"file '{c}.mp4'\n" for c in names))
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", "join.txt", "-c", "copy", "-movflags", "+faststart", "demo.mp4"], cwd=WORK, check=True)
    sys.exit(0)
v, s = stage()
server = subprocess.Popen([str(s / ".venv/bin/python"), "serve.py", "--port", str(A.port), "--sparc", str(s)], cwd=v, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
try:
    time.sleep(1.5)
    with sync_playwright() as p:
        b = p.chromium.launch(channel="chrome", headless=True, args=["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", f"--force-device-scale-factor={SCALE}"])
        for name in (A.only.split(",") if A.only else CH):
            t = Take(b, name)
            try:
                CH[name](t); t.finish()
            except Exception as e:
                t.pg.screenshot(path=str(WORK / f"fail_{name}.png")); t.ctx.close(); shutil.rmtree(t.dir, ignore_errors=True)
                print(f"FAILED {name}: {str(e)[:400]}", flush=True)
        b.close()
finally:
    server.terminate(); shutil.rmtree(WORK / "stage", ignore_errors=True)
print("TAKES DONE", flush=True)
