"""Tests for vision_workflow_builder.orchestration.run_start: writing a plan and the cancel checks."""

import json
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session
from tests.vision_workflow_builder.conftest import FakeClock
from tests.vision_workflow_builder.orchestration.test_fingerprints import (
    IMPORT_NODE,
    LINK,
    PREDICT_NODE,
    PROJECT,
    SHA,
    add_canvas,
    add_model,
    canvas,
)
from tests.vision_workflow_builder.storage.test_project_tables import add_project
from tests.vision_workflow_builder.storage.test_run_tables import block_run, insert, pipeline_run

from vision_workflow_builder.core.errors import AppError
from vision_workflow_builder.orchestration.planning import RunRequest, build_plan
from vision_workflow_builder.orchestration.run_files import block_run_folder
from vision_workflow_builder.orchestration.run_start import (
    cancellable_block_run,
    cancellable_pipeline_run,
    graph_pin,
    write_pipeline_run,
)
from vision_workflow_builder.pipeline.run_states import RunScope
from vision_workflow_builder.storage.run_tables import BlockRun, BlockRunInput, PipelineRun


def written(
    session: Session, workspace: Path, request: RunRequest
) -> tuple[PipelineRun, dict[str, BlockRun]]:
    """Plan and write a run of canvas version 1.

    Args:
        session: Write session.
        workspace: Workspace folder.
        request: What is asked.

    Returns:
        The pipeline run and its block runs by block id.
    """
    run_id = write_pipeline_run(session, workspace=workspace, plan=build_plan(session, PROJECT, request))
    run = session.get(PipelineRun, run_id)
    assert run is not None
    rows = session.scalars(select(BlockRun).where(BlockRun.pipeline_run_id == run_id))
    return run, {row.block_id or "": row for row in rows}


def input_json(workspace: Path, row: BlockRun) -> dict[str, Any]:
    """Read the ``input.json`` of a block run.

    Args:
        workspace: Workspace folder.
        row: The block run.

    Returns:
        Its content.
    """
    folder = block_run_folder(workspace, row)
    assert folder is not None
    return dict(json.loads(folder.input_file.read_text(encoding="utf-8")))


def links_of(session: Session, row: BlockRun) -> list[tuple[str, str | None]]:
    """List the input links of a block run.

    Args:
        session: Session.
        row: The block run.

    Returns:
        ``(port, upstream run id)`` pairs.
    """
    query = select(BlockRunInput).where(BlockRunInput.block_run_id == row.id)
    return [(link.port, link.upstream_block_run_id) for link in session.scalars(query)]


def test_a_full_run_queues_the_first_block_and_waits_for_the_rest(
    session: Session, clock: FakeClock, tmp_path: Path
) -> None:
    """The first block is queued and sealed; the next waits, linked to it; both get an ``input.json``."""
    add_project(session, clock)
    add_model(session)
    add_canvas(session, clock, 1, canvas(IMPORT_NODE, PREDICT_NODE, edges=(LINK,)))
    run, rows = written(session, tmp_path, RunRequest(1, RunScope.ALL))
    assert (run.state, run.scope, [entry["block_id"] for entry in run.plan]) == (
        "running",
        "all",
        ["imp", "pre"],
    )
    imp, pre = rows["imp"], rows["pre"]
    assert (imp.state, pre.state) == ("queued", "waiting_deps")
    assert imp.fingerprint is not None and pre.fingerprint is None
    assert links_of(session, pre) == [("items", imp.id)]
    assert input_json(tmp_path, imp) == {
        "block_id": "imp",
        "block": "import_data@1",
        "params": IMPORT_NODE["params"],
        "inputs": {},
        "pinned": {},
    }
    document = input_json(tmp_path, pre)
    assert document["inputs"] == {"items": [{"block_run_id": imp.id, "block_id": "imp", "fingerprint": None}]}
    assert document["pinned"] == {"model": {"id": "m1", "sha256": SHA}, "graph": {"mode": "implicit"}}


def test_a_block_run_reads_the_last_done_run_of_an_upstream_block_that_does_not_run(
    session: Session, clock: FakeClock, tmp_path: Path
) -> None:
    """A lone Predict is queued, sealed and linked to Import's done run; a gone model pins nothing."""
    add_project(session, clock)
    add_canvas(session, clock, 1, canvas(IMPORT_NODE, PREDICT_NODE, edges=(LINK,)))
    insert(session, block_run(PROJECT, clock, id="b1", block_id="imp", state="done", fingerprint="f" * 64))
    _run, rows = written(session, tmp_path, RunRequest(1, RunScope.BLOCK, "pre"))
    pre = rows["pre"]
    assert (pre.state, links_of(session, pre)) == ("queued", [("items", "b1")])
    assert input_json(tmp_path, pre)["inputs"]["items"][0]["fingerprint"] == "f" * 64
    assert input_json(tmp_path, pre)["pinned"]["model"] is None


def test_a_plan_where_nothing_runs_is_done_at_once(
    session: Session, clock: FakeClock, tmp_path: Path
) -> None:
    """Every ticked block skipped: the pipeline run is stored done with no block runs."""
    add_project(session, clock)
    add_canvas(session, clock, 1, canvas(IMPORT_NODE))
    request = RunRequest(1, RunScope.SELECTED, block_ids=("imp",), skip_block_ids=("imp",))
    run, rows = written(session, tmp_path, request)
    assert (run.state, run.finished_at is not None, rows) == ("done", True, {})


def test_graph_pins() -> None:
    """A version pins its number and hash; implicit pins its mode; a gone version pins nothing."""
    assert graph_pin((2, "h")) == {"mode": "version", "number": 2, "hash": "h"}
    assert graph_pin("implicit") == {"mode": "implicit"}
    assert graph_pin(None) is None


def test_cancel_checks_refuse_finished_runs(session: Session, clock: FakeClock) -> None:
    """Running runs may be cancelled; ended ones are refused with their state; unknown ones are not found."""
    add_project(session, clock)
    insert(
        session,
        pipeline_run(PROJECT, clock),
        pipeline_run(PROJECT, clock, id="r2", state="failed"),
        block_run(PROJECT, clock, id="b1", state="waiting_deps", pipeline_run_id="r1"),
        block_run(PROJECT, clock, id="b2", state="done", pipeline_run_id="r2"),
    )
    assert cancellable_pipeline_run(session, PROJECT, "r1").id == "r1"
    assert cancellable_block_run(session, PROJECT, "b1").id == "b1"
    for check, run_id, expected in (
        (cancellable_pipeline_run, "r2", ("pipeline_run_finished", {"run_id": "r2", "state": "failed"})),
        (cancellable_block_run, "b2", ("block_run_finished", {"block_run_id": "b2", "state": "done"})),
        (cancellable_block_run, "nope", ("block_run_not_found", None)),
    ):
        with pytest.raises(AppError) as caught:
            check(session, PROJECT, run_id)
        assert caught.value.code == expected[0]
        assert expected[1] is None or caught.value.params == expected[1]
