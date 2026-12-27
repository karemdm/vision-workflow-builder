"""Tests for vision_workflow_builder.pipeline.staleness: fingerprint v1 and the staleness truth table."""

from typing import Any

import pytest

from vision_workflow_builder.pipeline.run_states import BlockRunState
from vision_workflow_builder.pipeline.staleness import (
    BlockStatus,
    RunFacts,
    StaleReason,
    block_status,
    fingerprint,
    fingerprint_parts,
    import_extra,
    normalise_source,
    params_hash,
    predict_extra,
    stale_reasons,
)

IMPORT_PARAMS = {"source_path": "/data/street", "sampling": {"by": "time", "fps": 1.0}}
MODEL = ("m1", "a" * 64)
GRAPH = (3, "b" * 64)


def predict_parts(**changes: Any) -> dict[str, Any]:
    """Build the parts of a Predict block linked to one Import run.

    Args:
        **changes: ``params``, ``inputs``, ``model``, ``graph``, ``store_revision`` or ``version`` to change.

    Returns:
        The parts.
    """
    values: dict[str, Any] = {
        "params": {"model_id": "m1"},
        "inputs": {"items": ["r1"]},
        "model": MODEL,
        "graph": GRAPH,
        "store_revision": 4,
        "version": 1,
    } | changes
    extra = predict_extra(values["model"], values["graph"], values["store_revision"])
    return fingerprint_parts("predict", values["version"], values["params"], values["inputs"], extra)


def done_run(parts: dict[str, Any], **changes: Any) -> RunFacts:
    """Build a done run that was fingerprinted with some parts.

    Args:
        parts: Its fingerprint parts.
        **changes: Fields to override.

    Returns:
        The run facts.
    """
    values: dict[str, Any] = {
        "id": "r2",
        "state": BlockRunState.DONE,
        "fingerprint": fingerprint(parts),
        "fingerprint_parts": parts,
    }
    return RunFacts(**(values | changes))


@pytest.mark.parametrize(
    ("changes", "reasons"),
    [
        ({}, ()),
        ({"params": {"model_id": "m1", "scope": "all"}}, (StaleReason.PARAMS_CHANGED,)),
        ({"inputs": {"items": ["r9"]}}, (StaleReason.UPSTREAM_RAN,)),
        ({"inputs": {}}, (StaleReason.UPSTREAM_RAN,)),
        ({"store_revision": 5}, (StaleReason.STORE_CHANGED,)),
        ({"model": ("m1", "c" * 64)}, (StaleReason.MODEL_CHANGED,)),
        ({"graph": "implicit"}, (StaleReason.GRAPH_CHANGED,)),
        ({"graph": (4, "d" * 64)}, (StaleReason.GRAPH_CHANGED,)),
        ({"version": 2}, (StaleReason.BLOCK_VERSION_CHANGED,)),
        (
            {"params": {"model_id": "m2"}, "model": ("m2", "e" * 64), "store_revision": 9},
            (StaleReason.PARAMS_CHANGED, StaleReason.STORE_CHANGED, StaleReason.MODEL_CHANGED),
        ),
    ],
)
def test_each_changed_part_names_its_reason(
    changes: dict[str, Any], reasons: tuple[StaleReason, ...]
) -> None:
    """Every fingerprint part maps to its reason; several changes list several reasons in the fixed order."""
    assert stale_reasons(predict_parts(**changes), done_run(predict_parts())) == reasons


def test_adopted_and_foreign_runs_have_their_own_reasons() -> None:
    """An adopted run without a fingerprint is ``adopted_run``; a changed block type counts as a new version.

    A fingerprint that differs although no part does gives ``params_changed``, so a stale block always
    names a reason.
    """
    current = predict_parts()
    assert stale_reasons(current, RunFacts("r2", BlockRunState.DONE, adopted=True)) == (
        StaleReason.ADOPTED_RUN,
    )
    other_type = dict(current, type="import_data")
    assert stale_reasons(current, done_run(other_type)) == (StaleReason.BLOCK_VERSION_CHANGED,)
    assert stale_reasons(current, done_run(current, fingerprint="f" * 64)) == (StaleReason.PARAMS_CHANGED,)


def test_import_excludes_store_revision() -> None:
    """Import's extra holds source, target and sampling only, so a new import never makes Import stale."""
    extra = import_extra(IMPORT_PARAMS)
    assert extra == {"source": "/data/street", "target": None, "sampling": IMPORT_PARAMS["sampling"]}
    parts = fingerprint_parts("import_data", 1, IMPORT_PARAMS, {}, extra)
    assert "store_revision" not in parts["extra"]
    assert stale_reasons(parts, done_run(parts)) == ()
    moved = fingerprint_parts(
        "import_data", 1, IMPORT_PARAMS, {}, dict(extra, sampling={"by": "every_nth", "n": 2})
    )
    assert stale_reasons(moved, done_run(parts)) == (StaleReason.PARAMS_CHANGED,)


def test_fingerprint_parts_are_canonical() -> None:
    """Run ids are sorted and deduplicated per port, empty ports dropped; params hash as saved."""
    parts = fingerprint_parts("predict", 1, {"b": 1, "a": 2}, {"z": ["r2", "r1", "r2"], "empty": []}, {})
    assert parts == {
        "type": "predict",
        "version": 1,
        "params_hash": params_hash({"a": 2, "b": 1}),
        "inputs": {"z": ["r1", "r2"]},
        "extra": {},
    }
    assert fingerprint(parts) == fingerprint(dict(reversed(parts.items())))
    assert predict_extra(None, None, 0) == {"model": None, "graph": None, "store_revision": 0}


@pytest.mark.parametrize(
    ("source", "normalised"),
    [
        (None, None),
        ("   ", None),
        (7, None),
        (" /data/a/../street/ ", "/data/street"),
        ("C:/Data/Street", "c:\\data\\street"),
        ("D:\\Data\\.\\x", "d:\\data\\x"),
        ("\\\\server\\Share", "\\\\server\\share"),
    ],
)
def test_source_paths_are_normalised(source: object, normalised: str | None) -> None:
    """Separators and dot segments fold; Windows paths compare case-insensitively, POSIX paths do not."""
    assert normalise_source(source) == normalised


def test_block_status_order() -> None:
    """Active run first, then a last run without output, then never run, then the fingerprint decides."""
    current = predict_parts()
    done = done_run(current)
    failed = RunFacts("r3", BlockRunState.FAILED)
    assert block_status(current, BlockRunState.RUNNING, failed, done) == BlockStatus("running")
    assert block_status(current, None, failed, done) == BlockStatus("failed")
    assert block_status(current, None, RunFacts("r3", BlockRunState.OUTPUT_REMOVED), None) == BlockStatus(
        "output_removed"
    )
    assert block_status(current, None, None, None) == BlockStatus("never_run")
    assert block_status(current, None, done, done) == BlockStatus("up_to_date")
    assert block_status(predict_parts(store_revision=8), None, done, done) == BlockStatus(
        "stale", (StaleReason.STORE_CHANGED,)
    )
    with pytest.raises(ValueError, match="not an active run state"):
        block_status(current, BlockRunState.DONE, None, None)
