"""The VectorSpace panel's build requests are checked before anything runs."""

import pytest

from serve import BadRequest, build_args

GOOD = {
    "name": "custom",
    "layers": [{"kind": "exposed", "rows": 5, "cols": 5}, {"kind": "hidden", "rows": 6, "cols": 4},
               {"kind": "exposed", "rows": 3, "cols": 3}],
    "bounds": [1000, 800, 1000], "padding": [200, 150, 200],
    "outputs": 10, "image": 8, "frames": 300, "neuron": "realistic", "motion": "dynamics",
    "lr": 0.05, "restitution": 0.8, "drag": 0.05, "falloff": 200,
}


def test_good_setup_becomes_run_arguments():
    name, args = build_args(GOOD)
    assert name == "custom"
    assert args[args.index("--layers") + 1] == "e5x5,h6x4,e3x3"
    assert args[args.index("--bounds") + 1] == "1000,800,1000"
    assert args[args.index("--padding") + 1] == "200,150,200"
    assert "--seed" not in args  # blank seed: a fresh random start


@pytest.mark.parametrize("change", [
    {"name": "../etc"}, {"name": "a b"}, {"layers": []},
    {"layers": [{"kind": "exposed", "rows": 0, "cols": 5}]},
    {"layers": [{"kind": "weird", "rows": 5, "cols": 5}]},
    {"layers": [{"kind": "hidden", "rows": 60, "cols": 60}] * 3},  # too many nodes
    {"bounds": [1000, 1000]}, {"padding": [600, 200, 200]},
    {"frames": 0}, {"lr": "fast"}, {"neuron": "magic"}, {"seed": -1},
])
def test_bad_setups_are_refused(change):
    with pytest.raises(BadRequest):
        build_args({**GOOD, **change})


def test_layouts_save_list_and_refuse_bad_names(tmp_path):
    from serve import BadRequest, list_layouts, save_layout
    file = save_layout("Two boxes", {"saved": "2026-11-02T01:30", "boxes": [{}, {}]}, tmp_path)
    assert file == "Two_boxes.json"
    assert list_layouts(tmp_path) == [{"name": "Two boxes", "file": "Two_boxes.json", "saved": "2026-11-02T01:30", "boxes": 2}]
    for bad in ["../escape", "", "x" * 61, None]:
        with pytest.raises(BadRequest):
            save_layout(bad, {"boxes": []}, tmp_path)
    with pytest.raises(BadRequest):
        save_layout("no boxes", {}, tmp_path)


def test_training_choices_become_run_arguments(monkeypatch):
    import serve
    from serve import training_args
    monkeypatch.setattr(serve, "first_image_of", lambda digit: 100 + digit)  # needs no SPARC checkout
    assert training_args({"data": "test"}) == ["--dataset", "--epochs", "1"]
    assert training_args({"data": "full", "lr": 0.01}) == ["--dataset", "--epochs", "3", "--lr", "0.01"]
    assert training_args({"data": "digit", "digit": 7, "frames": 200}) == ["--image", "107", "--frames", "200"]
    assert training_args({"image": 8, "frames": 300})[:2] == ["--image", "8"]  # older setups still work
    with pytest.raises(BadRequest):
        training_args({"data": "everything"})


def test_runs_are_served_from_the_sparc_checkout(tmp_path, monkeypatch):
    import serve
    monkeypatch.setattr(serve, "SPARC_HOME", tmp_path)
    handler = serve.Handler.__new__(serve.Handler)
    handler.directory = str(serve.PROJECT)
    assert handler.translate_path("/runs/index.json") == str(tmp_path / "runs" / "index.json")
    assert handler.translate_path("/viewer/index.html") == str(serve.PROJECT / "viewer" / "index.html")
    assert handler.translate_path("/runs/../../etc/passwd").startswith(str(tmp_path))
