"""Tests for vision_workflow_builder.orchestration.state: the state payload and the run reads."""

import pytest
from sqlalchemy.orm import Session
from tests.vision_workflow_builder.conftest import FakeClock
from tests.vision_workflow_builder.orchestration.test_fingerprints import (
    IMPORT_NODE,
    LINK,
    PREDICT_NODE,
    add_canvas,
    add_model,
    canvas,
    node,
)
from tests.vision_workflow_builder.orchestration.test_reconcile import activity_row, add_activity
from tests.vision_workflow_builder.storage.test_project_tables import add_project
from tests.vision_workflow_builder.storage.test_run_tables import artifact, block_run, insert, pipeline_run

from vision_workflow_builder.activities.models import ActivityStatus
from vision_workflow_builder.core.errors import AppError
from vision_workflow_builder.orchestration.fingerprints import node_parts
from vision_workflow_builder.orchestration.state import (
    BLOCK_RUN_NOT_FOUND,
    PIPELINE_RUN_NOT_FOUND,
    LastRunView,
    block_run_detail,
    list_block_runs,
    list_pipeline_runs,
    pipeline_run_detail,
    pipeline_state,
)
from vision_workflow_builder.pipeline.run_states import BlockRunKind
from vision_workflow_builder.pipeline.staleness import fingerprint
from vision_workflow_builder.projects.errors import ProjectError
from vision_workflow_builder.storage.project_tables import Project
from vision_workflow_builder.storage.run_tables import BlockRunInput
from vision_workflow_builder.tasks.models import ItemKind, ItemSpec, SourceKind
from vision_workflow_builder.tasks.service import TaskService

PROJECT = "p-P"
FAILED = {"code": "upstream_failed", "message": "Not run", "params": {"block_id": "imp"}}


def sealed(session: Session, project: Project, data: dict[str, object], inputs: dict[str, list[str]]) -> dict:
    """Compute the fingerprint columns a run of a node would have been sealed with now.

    Args:
        session: Session.
        project: The project row.
        data: The node as JSON.
        inputs: Upstream run ids per port.

    Returns:
        ``fingerprint`` and ``fingerprint_parts`` column values.
    """
    parts = node_parts(session, project, node(data), inputs)
    return {"fingerprint": fingerprint(parts), "fingerprint_parts": parts}


def seed_canvas(session: Session, clock: FakeClock) -> None:
    """Build a canvas whose five blocks each show another state, with a running pipeline run.

    ``imp`` is up to date with a task of three items; ``pre`` ran before the store changed, so it is
    stale; ``live`` has a queued run whose activity runs; ``bad`` failed last; ``new`` never ran.

    Args:
        session: Session.
        clock: Fake clock.
    """
    project = add_project(session, clock)
    add_model(session)
    live = {"id": "live", "block": "predict@1", "params": {}}
    bad = dict(IMPORT_NODE, id="bad")
    new = dict(IMPORT_NODE, id="new")
    add_canvas(session, clock, 1, canvas(IMPORT_NODE))
    add_canvas(session, clock, 2, canvas(IMPORT_NODE, PREDICT_NODE, live, bad, new, edges=(LINK,)))
    specs = [ItemSpec(ItemKind.IMAGE, "d" * 64, 10, f"img{index}.png") for index in range(3)]
    task = TaskService().create_task(session, PROJECT, "batch", SourceKind.FOLDER, specs)
    insert(
        session,
        pipeline_run(PROJECT, clock, state="done", version_number=1),
        pipeline_run(PROJECT, clock, id="r2", version_number=2, scope="from", root_block_id="imp"),
        block_run(
            PROJECT,
            clock,
            id="b1",
            block_id="imp",
            state="done",
            outputs={"task_ids": [task.task.id]},
            **sealed(session, project, IMPORT_NODE, {}),
        ),
        block_run(
            PROJECT,
            clock,
            id="b2",
            block_id="pre",
            block_type="predict",
            state="done",
            outputs={"summary": {"items": 4, "done": 3, "failed": 1}},
            **sealed(session, project, PREDICT_NODE, {"items": ["b1"]}),
        ),
        block_run(
            PROJECT, clock, id="b3", block_id="live", block_type="predict", state="queued", activity_id="a3"
        ),
        block_run(
            PROJECT, clock, id="b4", block_id="bad", state="cancelled", error=FAILED, pipeline_run_id="r2"
        ),
        block_run(
            PROJECT, clock, id="b5", block_id="bad", state="queued", activity_id="a5", pipeline_run_id="r2"
        ),
    )
    add_activity(
        session, activity_row("a3", clock(), ActivityStatus.RUNNING, block_run_id="b3", progress=0.4)
    )
    add_activity(session, activity_row("a5", clock(), ActivityStatus.WAITING, block_run_id="b5"))
    project.store_revision += 1
    session.flush()


def test_state_payload_names_each_block_state(session: Session, clock: FakeClock) -> None:
    """Up to date, stale with its reason, running with progress, queued, never run; active pipeline run."""
    seed_canvas(session, clock)
    state = pipeline_state(session, PROJECT)
    assert (state.version_number, state.store_revision) == (2, 1)
    summary = {
        block_id: (entry.state, entry.stale_reasons, entry.progress, entry.active_run_id, entry.key_count)
        for block_id, entry in state.blocks.items()
    }
    assert summary == {
        "imp": ("up_to_date", [], None, None, 3),
        "pre": ("stale", ["store_changed"], None, None, 3),
        "live": ("running", [], 0.4, "b3", None),
        "bad": ("queued", [], None, "b5", None),
        "new": ("never_run", [], None, None, None),
    }
    assert state.blocks["bad"].last_run == LastRunView("b4", "cancelled", None, FAILED)
    assert state.blocks["imp"].eta_seconds is None
    active = state.active_pipeline_run
    assert active is not None and (active.id, active.scope, active.root_block_id, active.version_number) == (
        "r2",
        "from",
        "imp",
        2,
    )


def test_state_before_the_first_save_and_of_an_unknown_project(session: Session, clock: FakeClock) -> None:
    """No canvas version gives no blocks and no version; an unknown project is ``project_not_found``."""
    add_project(session, clock)
    state = pipeline_state(session, PROJECT)
    assert (state.version_number, state.store_revision, state.blocks, state.active_pipeline_run) == (
        None,
        0,
        {},
        None,
    )
    with pytest.raises(ProjectError) as missing:
        pipeline_state(session, "p-none")
    assert missing.value.code == "project_not_found"


def test_run_lists_and_details_show_live_states(session: Session, clock: FakeClock) -> None:
    """Rows list newest first with ``running`` derived; details carry files, inputs or block runs."""
    seed_canvas(session, clock)
    insert(
        session,
        block_run(PROJECT, clock, id="x1", kind="action", block_id=None, action="export", state="done"),
        artifact("b2", clock, id="art1"),
        BlockRunInput(
            block_run_id="b2", port="items", upstream_block_run_id="b1", upstream_fingerprint="f" * 64
        ),
    )
    page = list_block_runs(session, PROJECT)
    assert [(live.row.id, live.state) for live in page.items] == [
        ("x1", "done"),
        ("b5", "queued"),
        ("b4", "cancelled"),
        ("b3", "running"),
        ("b2", "done"),
        ("b1", "done"),
    ]
    only_live = list_block_runs(session, PROJECT, block_id="live", kind=BlockRunKind.BLOCK)
    assert [(live.row.id, live.progress) for live in only_live.items] == [("b3", 0.4)]
    detail = block_run_detail(session, PROJECT, "b2")
    assert [row.id for row in detail.artifacts] == ["art1"]
    assert [(row.port, row.upstream_fingerprint) for row in detail.inputs] == [("items", "f" * 64)]
    runs = list_pipeline_runs(session, PROJECT)
    assert [row.id for row in runs.items] == ["r2", "r1"]
    run = pipeline_run_detail(session, PROJECT, "r2")
    assert [(live.row.id, live.state) for live in run.block_runs] == [("b4", "cancelled"), ("b5", "queued")]


@pytest.mark.parametrize(
    ("read", "code"), [(block_run_detail, BLOCK_RUN_NOT_FOUND), (pipeline_run_detail, PIPELINE_RUN_NOT_FOUND)]
)
def test_runs_of_another_project_are_not_found(
    session: Session, clock: FakeClock, read: object, code: str
) -> None:
    """A missing id, or the id of another project's run, is a 404 code naming the id."""
    add_project(session, clock)
    other = add_project(session, clock, "Q").id
    insert(session, pipeline_run(other, clock, id="r1"), block_run(other, clock, id="r1"))
    for run_id in ("r1", "missing"):
        with pytest.raises(AppError) as refused:
            read(session, PROJECT, run_id)  # type: ignore[operator]
        assert refused.value.code == code and run_id in refused.value.params.values()
