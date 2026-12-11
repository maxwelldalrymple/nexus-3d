"""The hosted demo build copies the viewer and the chosen runs into docs/, and refuses bad input."""

import json

import pytest

from tools.build_pages import BuildError, build


def project_with_runs(tmp_path, runs=("alpha", "beta")):
    project = tmp_path / "nexus-3d"
    (project / "viewer" / "js").mkdir(parents=True)
    (project / "viewer" / "index.html").write_text("<html></html>")
    (project / "viewer" / "js" / "main.js").write_text("// viewer")
    sparc = tmp_path / "SPARC"
    for name in runs:
        (sparc / "runs" / name).mkdir(parents=True)
        (sparc / "runs" / name / "manifest.json").write_text("{}")
        (sparc / "runs" / name / "positions.bin").write_bytes(b"\x00" * 12)
    return project, sparc


def test_build_copies_viewer_and_runs(tmp_path):
    project, sparc = project_with_runs(tmp_path)
    result = build(sparc, ["beta"], project)
    docs = project / "docs"
    assert (docs / "viewer" / "js" / "main.js").read_text() == "// viewer"
    assert (docs / "runs" / "beta" / "positions.bin").stat().st_size == 12
    assert not (docs / "runs" / "alpha").exists()  # only the runs asked for
    assert json.loads((docs / "runs" / "index.json").read_text()) == ["beta"]
    assert "viewer/" in (docs / "index.html").read_text()
    assert (docs / ".nojekyll").exists()
    assert result["runs"] == ["beta"] and result["bytes"] > 0


def test_rebuild_drops_runs_no_longer_listed_and_keeps_other_docs(tmp_path):
    project, sparc = project_with_runs(tmp_path)
    (project / "docs").mkdir()
    (project / "docs" / "demo.mp4").write_bytes(b"video")
    build(sparc, ["alpha", "beta"], project)
    build(sparc, ["alpha"], project)
    assert not (project / "docs" / "runs" / "beta").exists()
    assert (project / "docs" / "demo.mp4").read_bytes() == b"video"


@pytest.mark.parametrize("runs", [[], ["../etc"], ["a b"], ["missing"]])
def test_bad_run_lists_are_refused_before_anything_is_written(tmp_path, runs):
    project, sparc = project_with_runs(tmp_path)
    with pytest.raises(BuildError):
        build(sparc, runs, project)
    assert not (project / "docs").exists()
