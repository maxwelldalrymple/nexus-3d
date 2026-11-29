"""Axon Atlas: local server for the 3D viewer.

    python serve.py                          # SPARC checkout next to this one (../SPARC)
    python serve.py --sparc /path/to/SPARC   # or SPARC_HOME=/path/to/SPARC python serve.py
    # then open http://localhost:8770/viewer/

The viewer reads recorded runs from <SPARC>/runs/ (served here at /runs/). The VectorSpace panel can also build a
new run: POST /api/run with a JSON network + simulation setup starts `python -m sparc.run ...` inside the SPARC
checkout (its .venv if it has one) and returns a job id; GET /api/run/<id> reports progress.

Saved layouts (the viewer's boxes, their runs and every setting, the camera) live as JSON files in layouts/:
GET /api/layouts lists them, GET /api/layouts/<file> opens one, POST /api/layouts saves {name, layout},
DELETE /api/layouts/<file> removes one.
Everything is checked against fixed limits and passed as an argument list (never through a shell),
and the server only listens on this computer (127.0.0.1).
"""

import argparse
import json
import os
import re
import subprocess
import sys
import threading
import uuid
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

PROJECT = Path(__file__).resolve().parent
SPARC_HOME = Path(os.environ.get("SPARC_HOME", PROJECT.parent / "SPARC")).resolve()
PORT = int(os.environ.get("SPARC_PORT", 8770))
NAME = re.compile(r"^[A-Za-z0-9_-]{1,40}$")
MAX_LAYERS = 12
MAX_SIDE = 60  # rows or columns per layer
MAX_NODES = 6000
jobs: dict[str, dict] = {}
LAYOUTS = PROJECT / "layouts"
LAYOUT_NAME = re.compile(r"^[A-Za-z0-9 _-]{1,60}$")
LAYOUT_FILE = re.compile(r"^[A-Za-z0-9_-]{1,60}\.json$")
MAX_LAYOUT_BYTES = 2_000_000


def sparc_python() -> str:
    """The SPARC checkout's own interpreter when it has a .venv, else this one."""
    for venv in (SPARC_HOME / ".venv" / "bin" / "python", SPARC_HOME / ".venv" / "Scripts" / "python.exe"):
        if venv.exists():
            return str(venv)
    return sys.executable


class BadRequest(ValueError):
    pass


def number(cfg, key, lo, hi, default, integer=False):
    value = cfg.get(key, default)
    try:
        value = int(value) if integer else float(value)
    except (TypeError, ValueError):
        raise BadRequest(f"{key} must be a number")
    if not lo <= value <= hi:
        raise BadRequest(f"{key} must be between {lo} and {hi}")
    return value


def first_image_of(digit: int) -> int:
    """Row of the first training image showing this digit (asks the SPARC checkout, which holds the data)."""
    code = ("import sys, numpy as np; from sparc.data import load_mnist; _, y = load_mnist('train'); "
            "print(int(np.flatnonzero(y == int(sys.argv[1]))[0]))")
    out = subprocess.run([sparc_python(), "-c", code, str(int(digit))], cwd=SPARC_HOME,
                         capture_output=True, text=True, check=True)
    return int(out.stdout.strip().splitlines()[-1])


def training_args(cfg: dict) -> list[str]:
    """What the network learns from: data "test" (every image, 1 pass), "full" (every image, 3 passes) or
    "digit" (the first image of one digit, over `frames` frames). Older setups send an image number."""
    data = cfg.get("data", "digit" if "image" in cfg else "test")
    if data not in ("test", "full", "digit"):
        raise BadRequest("training must be test, full or digit")
    if data == "digit":
        image = (number(cfg, "image", 0, 41999, 8, integer=True) if "image" in cfg and "digit" not in cfg
                 else first_image_of(number(cfg, "digit", 0, 9, 5, integer=True)))
        args = ["--image", str(image), "--frames", str(number(cfg, "frames", 2, 3000, 600, integer=True))]
    else:
        args = ["--dataset", "--epochs", "1" if data == "test" else "3"]
    if cfg.get("lr") not in (None, ""):  # blank: the run's own best setting for this kind of training
        args += ["--lr", f"{number(cfg, 'lr', 0, 10, None):g}"]
    return args


def build_args(cfg: dict) -> tuple[str, list[str]]:
    """Validate a setup from the panel and turn it into sparc.run arguments."""
    name = str(cfg.get("name", "custom"))
    if not NAME.match(name):
        raise BadRequest("run name: letters, numbers, - and _ only (up to 40)")

    layers = cfg.get("layers")
    if not isinstance(layers, list) or not 1 <= len(layers) <= MAX_LAYERS:
        raise BadRequest(f"between 1 and {MAX_LAYERS} layers")
    parts, nodes = [], 0
    for i, layer in enumerate(layers):
        kind = layer.get("kind")
        if kind not in ("exposed", "hidden"):
            raise BadRequest(f"layer {i}: kind must be exposed or hidden")
        rows = number(layer, "rows", 1, MAX_SIDE, None, integer=True)
        cols = number(layer, "cols", 1, MAX_SIDE, None, integer=True)
        nodes += rows * cols
        parts.append(f"{kind[0]}{rows}x{cols}")
    if nodes > MAX_NODES:
        raise BadRequest(f"{nodes} nodes is more than the limit of {MAX_NODES}")

    bounds = [number({"v": v}, "v", 100, 10000, None) for v in cfg.get("bounds", [1000] * 3)]
    padding = [number({"v": v}, "v", 0, 5000, None) for v in cfg.get("padding", [200] * 3)]
    if len(bounds) != 3 or len(padding) != 3:
        raise BadRequest("bounds and padding need x, y and z")
    if any(p * 2 >= b for p, b in zip(padding, bounds)):
        raise BadRequest("padding must be less than half the space on every axis")

    motion = cfg.get("motion", "dynamics")
    neuron = cfg.get("neuron", "realistic")
    if motion not in ("dynamics", "resultant", "random") or neuron not in ("realistic", "spiking", "smooth"):
        raise BadRequest("unknown motion or neuron type")

    args = [
        "--name", name,
        "--layers", ",".join(parts),
        "--bounds", ",".join(f"{v:g}" for v in bounds),
        "--padding", ",".join(f"{v:g}" for v in padding),
        "--outputs", str(number(cfg, "outputs", 0, 10, 10, integer=True)),
        *training_args(cfg),
        "--motion", motion,
        "--neuron", neuron,
        "--restitution", f"{number(cfg, 'restitution', 0, 1, 0.8):g}",
        "--drag", f"{number(cfg, 'drag', 0, 1, 0.05):g}",
        "--falloff", f"{number(cfg, 'falloff', 0, 100000, 200):g}",
        "--repulsion", f"{number(cfg, 'repulsion', 0, 100000, 3000):g}",
        "--density", f"{number(cfg, 'density', 0.01, 1, 0.2):g}",
        "--growth", f"{number(cfg, 'growth', 0, 1, 0.15):g}",
    ]
    if cfg.get("prune") is False:
        args.append("--no-prune")
    if cfg.get("seed") not in (None, ""):
        args += ["--seed", str(number(cfg, "seed", 0, 2**31 - 1, None, integer=True))]
    if cfg.get("train") is False:
        args.append("--no-train")
    return name, args


def layout_file(name: str) -> str:
    """The file a layout called `name` is saved in: spaces become underscores."""
    if not isinstance(name, str) or not LAYOUT_NAME.match(name.strip()):
        raise BadRequest("layout names use letters, numbers, spaces, - and _ (up to 60)")
    return name.strip().replace(" ", "_") + ".json"


def save_layout(name: str, layout: dict, folder: Path = LAYOUTS) -> str:
    if not isinstance(layout, dict) or not isinstance(layout.get("boxes"), list):
        raise BadRequest("a layout needs a list of boxes")
    file = layout_file(name)
    folder.mkdir(exist_ok=True)
    (folder / file).write_text(json.dumps({**layout, "name": name.strip()}, indent=1))
    return file


def list_layouts(folder: Path = LAYOUTS) -> list[dict]:
    """Every saved layout, newest first: its name, file, when it was saved and how many boxes it has."""
    out = []
    for path in folder.glob("*.json") if folder.exists() else []:
        try:
            data = json.loads(path.read_text())
        except (OSError, json.JSONDecodeError):
            continue
        out.append({"name": data.get("name", path.stem), "file": path.name, "saved": data.get("saved"),
                    "boxes": len(data.get("boxes", []))})
    return sorted(out, key=lambda d: d["saved"] or "", reverse=True)


def run_job(job_id: str, args: list[str]) -> None:
    job = jobs[job_id]
    proc = subprocess.Popen(
        [sparc_python(), "-m", "sparc.run", *args],
        cwd=SPARC_HOME, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
    )
    for line in proc.stdout:
        job["output"].append(line.rstrip())
    job["status"] = "done" if proc.wait() == 0 else "failed"


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(PROJECT), **kwargs)

    def translate_path(self, path):
        """/runs/... comes from the SPARC checkout; everything else from this folder."""
        if urlsplit(path).path.startswith("/runs/"):
            home, self.directory = self.directory, str(SPARC_HOME)
            try:
                return super().translate_path(path)
            finally:
                self.directory = home
        return super().translate_path(path)

    def send_json(self, status: int, body: dict) -> None:
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        if self.path == "/api/layouts":
            try:
                length = int(self.headers.get("Content-Length", 0))
                if length > MAX_LAYOUT_BYTES:
                    raise BadRequest("layout too large")
                body = json.loads(self.rfile.read(length) or b"{}")
                file = save_layout(body.get("name"), body.get("layout"))
            except (BadRequest, json.JSONDecodeError, AttributeError) as err:
                return self.send_json(400, {"error": str(err)})
            return self.send_json(200, {"file": file})
        if self.path != "/api/run":
            return self.send_json(404, {"error": "not found"})
        try:
            length = int(self.headers.get("Content-Length", 0))
            if length > 100_000:
                raise BadRequest("request too large")
            name, args = build_args(json.loads(self.rfile.read(length) or b"{}"))
        except (BadRequest, json.JSONDecodeError, AttributeError) as err:
            return self.send_json(400, {"error": str(err)})
        if any(j["status"] == "running" for j in jobs.values()):
            return self.send_json(409, {"error": "a run is already being built; wait for it to finish"})
        job_id = uuid.uuid4().hex[:12]
        jobs[job_id] = {"status": "running", "name": name, "output": []}
        threading.Thread(target=run_job, args=(job_id, args), daemon=True).start()
        self.send_json(202, {"job": job_id, "name": name})

    def do_DELETE(self):
        file = self.path.removeprefix("/api/layouts/")
        if not self.path.startswith("/api/layouts/") or not LAYOUT_FILE.match(file):
            return self.send_json(404, {"error": "not found"})
        (LAYOUTS / file).unlink(missing_ok=True)
        self.send_json(200, {"deleted": file})

    def do_GET(self):
        if self.path == "/api/layouts":
            return self.send_json(200, {"layouts": list_layouts()})
        if self.path.startswith("/api/layouts/"):
            file = self.path.removeprefix("/api/layouts/")
            if not LAYOUT_FILE.match(file) or not (LAYOUTS / file).exists():
                return self.send_json(404, {"error": "no such layout"})
            return self.send_json(200, json.loads((LAYOUTS / file).read_text()))
        if self.path.startswith("/api/run/"):
            job = jobs.get(self.path.rsplit("/", 1)[-1])
            if not job:
                return self.send_json(404, {"error": "no such job"})
            return self.send_json(200, {**job, "output": job["output"][-20:]})
        super().do_GET()

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")  # always serve the latest runs and viewer code
        super().end_headers()

    def log_message(self, fmt, *args):
        if not self.path.startswith("/api/run/"):  # don't log progress polling
            super().log_message(fmt, *args)


def main() -> None:
    global SPARC_HOME
    parser = argparse.ArgumentParser(description="Axon Atlas server")
    parser.add_argument("--sparc", type=Path, default=SPARC_HOME, help="SPARC checkout whose runs/ to show")
    parser.add_argument("--port", type=int, default=PORT)
    args = parser.parse_args()
    SPARC_HOME = args.sparc.resolve()
    if not (SPARC_HOME / "runs").is_dir():
        print(f"warning: no runs/ folder in {SPARC_HOME}; record one with SPARC (python -m sparc.run) first")
    server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    print(f"Serving http://localhost:{args.port}/viewer/  (runs from {SPARC_HOME / 'runs'})")
    server.serve_forever()


if __name__ == "__main__":
    main()
