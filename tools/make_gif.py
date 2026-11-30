"""Cut the README preview (docs/demo.gif) from the recorded chapters: python tools/make_gif.py WORKDIR"""
import json
import subprocess
import sys
from pathlib import Path

W = Path(sys.argv[1])
CLIPS = [("runs", "Run menu open", -0.6, 3.2), ("runs", "Double-click a ghost", -1.2, 3), ("camera", "Drag to orbit", -1.2, 2.4), ("camera", "Spin fast", -0.8, 3.6),
         ("playback", "Play button", -0.6, 3), ("links_firing", "Connections on", -0.8, 2.2), ("links_firing", "Play with firing on", -1.6, 3),
         ("rewire_physics", "All three together", -1.4, 2.6), ("rewire_physics", "Force arrows", -1, 2), ("rewire_physics", "Collision flashes", -0.6, 2.6),
         ("slice_", "Width position", -1.8, 2.4), ("nodes", "Choose a colour", -0.8, 2), ("groups", "A shape", -1, 2.2), ("build", "Build and run", -0.6, 2), ("build", "The new run opens", -1, 2.6),
         ("layouts", "Load a two-run layout", -1, 2.2)]
inputs, f = [], ""
for i, (c, item, start, dur) in enumerate(CLIPS):
    t = next(t for n, t in json.loads((W / f"{c}.json").read_text())["items"] if n.startswith(item)) + start
    inputs += ["-ss", f"{max(0, t):.2f}", "-t", str(dur), "-i", str(W / f"{c}.mp4")]
    f += f"[{i}:v]setpts=PTS-STARTPTS,fps=8,scale=960:-1:flags=lanczos[v{i}];"
f += "".join(f"[v{i}]" for i in range(len(CLIPS))) + f"concat=n={len(CLIPS)}:v=1,split[a][b];[a]palettegen=max_colors=96:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle"
subprocess.run(["ffmpeg", "-loglevel", "error", "-y", *inputs, "-filter_complex", f, str(W / "demo.gif")], check=True)
