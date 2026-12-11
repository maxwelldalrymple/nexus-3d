"""Build the hosted demo: a copy of the viewer plus a few recorded runs, as static files under docs/.

    python tools/build_pages.py --runs dev13-mnist                 # SPARC checkout next to this one (../SPARC)
    python tools/build_pages.py --sparc /path/to/SPARC --runs a b  # or SPARC_HOME=/path/to/SPARC

GitHub Pages serves docs/, so after a commit and push the viewer is live at
https://<user>.github.io/nexus-3d/viewer/ with the chosen runs in its Run menu.

The hosted copy has no server behind it. Playback, camera, charts and every view option work; building a new
run and saving layouts to disk need `python serve.py` on your own computer, and the viewer says so.

Standard library only. It copies files and never deletes anything outside docs/viewer/ and docs/runs/.
"""

import argparse
import json
import os
import re
import shutil
import sys
from pathlib import Path

PROJECT = Path(__file__).resolve().parent.parent
NAME = re.compile(r"^[A-Za-z0-9_-]{1,40}$")  # the same rule serve.py applies to run names
MAX_FILE = 95 * 1024 * 1024  # GitHub refuses files over 100 MB
WARN_TOTAL = 300 * 1024 * 1024  # a demo anyone can open should load quickly
REDIRECT = """<!doctype html>
<meta charset="utf-8">
<title>NEXUS-3D</title>
<meta http-equiv="refresh" content="0; url=viewer/">
<a href="viewer/">Open the NEXUS-3D viewer</a>
"""


class BuildError(Exception):
    pass


def folder_size(folder: Path) -> int:
    return sum(f.stat().st_size for f in folder.rglob("*") if f.is_file())


def build(sparc: Path, runs: list[str], project: Path = PROJECT) -> dict:
    """Copy viewer/ and the named runs into <project>/docs. Returns {"runs": [...], "bytes": total}."""
    if not runs:
        raise BuildError("name at least one run with --runs")
    source = sparc / "runs"
    for name in runs:
        if not NAME.match(name):
            raise BuildError(f"run name {name!r}: letters, numbers, - and _ only (up to 40)")
        if not (source / name / "manifest.json").is_file():
            raise BuildError(f"no recorded run at {source / name} (it needs a manifest.json)")
        for f in (source / name).rglob("*"):
            if f.is_file() and f.stat().st_size > MAX_FILE:
                raise BuildError(f"{f} is over 95 MB, which GitHub will refuse; record a shorter run")

    docs = project / "docs"
    for part in ("viewer", "runs"):  # rebuilt from scratch so removed files and runs drop out
        shutil.rmtree(docs / part, ignore_errors=True)
    shutil.copytree(project / "viewer", docs / "viewer")
    for name in runs:
        shutil.copytree(source / name, docs / "runs" / name)
    (docs / "runs" / "index.json").write_text(json.dumps(runs))
    (docs / "index.html").write_text(REDIRECT)
    (docs / ".nojekyll").touch()  # serve every file as it is
    return {"runs": runs, "bytes": folder_size(docs / "runs") + folder_size(docs / "viewer")}


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="Build the hosted NEXUS-3D demo into docs/.")
    parser.add_argument("--sparc", type=Path,
                        default=Path(os.environ.get("SPARC_HOME", PROJECT.parent / "SPARC")),
                        help="the SPARC checkout holding runs/ (default: ../SPARC or SPARC_HOME)")
    parser.add_argument("--runs", nargs="+", required=True, help="recorded runs to include, first one opens")
    args = parser.parse_args(argv)
    try:
        result = build(args.sparc.resolve(), args.runs)
    except BuildError as err:
        print(f"build_pages: {err}", file=sys.stderr)
        return 1
    size = result["bytes"] / 1024 / 1024
    print(f"docs/viewer and docs/runs built: {len(result['runs'])} run(s), {size:.1f} MB")
    if result["bytes"] > WARN_TOTAL:
        print("That is a lot to download for a demo. Fewer or shorter runs will open faster.")
    print("Commit docs/ and push; GitHub Pages then serves it at /nexus-3d/viewer/")
    return 0


if __name__ == "__main__":
    sys.exit(main())
