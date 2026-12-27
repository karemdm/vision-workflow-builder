"""Tests for vision_workflow_builder.orchestration.planning: order, scopes, reasons, flags and refusals."""

from dataclasses import dataclass, field, replace
from typing import Any

import pytest
from sqlalchemy.orm import Session
from tests.vision_workflow_builder.conftest import FakeClock
from tests.vision_workflow_builder.orchestration.test_fingerprints import (
    IMPORT_NODE,
    LINK,
    PREDICT_NODE,
    PROJECT,
    add_canvas,
    canvas,
)
from tests.vision_workflow_builder.storage.test_project_tables import add_project
from tests.vision_workflow_builder.storage.test_run_tables import block_run, insert, pipeline_run

from vision_workflow_builder.activities.kinds import DATA_IMPORT, KindRegistry
from vision_workflow_builder.blocks._registry import PIPELINE_BLOCKS
from vision_workflow_builder.blocks.import_data.manifest import MANIFEST as IMPORT_MANIFEST
from vision_workflow_builder.core.errors import AppError
from vision_workflow_builder.orchestration.planning import (
    BlockCheck,
    BlockFlags,
    RunRequest,
    block_checks,
    block_flags,
    build_plan,
    plan_entries,
    run_block_checks,
    topological_order,
)
from vision_workflow_builder.orchestration.state import BlockStateView
from vision_workflow_builder.pipeline.document import parse_document
from vision_workflow_builder.pipeline.launch import LaunchRequest
from vision_workflow_builder.pipeline.run_states import RunScope

SECOND_IMPORT = {"id": "imp2", "block": "import_data@1", "params": {"source_path": "/data/other"}}
TWO_BLOCKS = canvas(IMPORT_NODE, PREDICT_NODE, edges=(LINK,))


def view(state: str, *reasons: str) -> BlockStateView:
    """Build the state of a block.

    Args:
        state: Its state.
        *reasons: Its stale reasons.

    Returns:
        The view.
    """
    return BlockStateView(state, list(reasons), None, None, None, None, None)


def plan_of(session: Session, clock: FakeClock, document: dict[str, Any], request: RunRequest) -> list[Any]:
    """Save a canvas as version 1 of project ``p-P`` and plan a run of it.

    Args:
        session: Session.
        clock: Fake clock.
        document: The canvas.
        request: What is asked.

    Returns:
        ``(block_id, will_run, reasons)`` of each entry.
    """
    add_project(session, clock)
    add_canvas(session, clock, 1, document)
    plan = build_plan(session, PROJECT, request)
    return [(entry.block_id, entry.will_run, list(entry.reasons)) for entry in plan.entries]


def refused(session: Session, request: RunRequest) -> tuple[str, dict[str, Any]]:
    """Plan a run that must be refused.

    Args:
        session: Session.
        request: What is asked.

    Returns:
        The refusal code and params.
    """
    with pytest.raises(AppError) as caught:
        build_plan(session, PROJECT, request)
    return caught.value.code, caught.value.params


@dataclass
class CheckingService:
    """A block service that only checks runs (``CheckedBlockService``); it records each check.

    Attributes:
        checked: ``(block_id, upstream_ready)`` of each check.
    """

    checked: list[tuple[str, bool]] = field(default_factory=list)

    def check(self, request: LaunchRequest, *, upstream_ready: bool) -> None:
        """Record the check.

        Args:
            request: The run.
            upstream_ready: Whether upstream outputs exist.
        """
        self.checked.append((request.block_id, upstream_ready))


def test_order_follows_links_and_keeps_document_order() -> None:
    """A block comes after its sources; independent blocks keep their order; a loop is refused."""
    later_link = {**LINK, "id": "e2", "source": {"node": "imp2", "port": "items"}}
    document = parse_document(canvas(PREDICT_NODE, SECOND_IMPORT, IMPORT_NODE, edges=(LINK, later_link)))
    assert topological_order(document) == ["imp2", "imp", "pre"]
    loop = parse_document(
        canvas(
            IMPORT_NODE,
            PREDICT_NODE,
            edges=(LINK, {"id": "e3", "source": LINK["target"], "target": LINK["source"]}),
        )
    )
    with pytest.raises(ValueError, match="loop"):
        topological_order(loop)


@pytest.mark.parametrize(
    ("request_", "expected"),
    [
        (
            RunRequest(1, RunScope.ALL),
            [("imp", True, ["never_run"]), ("pre", True, ["never_run", "upstream_will_run"])],
        ),
        (
            RunRequest(1, RunScope.FROM_HERE, "imp"),
            [("imp", True, ["never_run"]), ("pre", True, ["never_run", "upstream_will_run"])],
        ),
        (RunRequest(1, RunScope.BLOCK, "imp"), [("imp", True, ["never_run"])]),
        (
            RunRequest(1, RunScope.SELECTED, block_ids=("imp", "pre"), skip_block_ids=("pre",)),
            [("imp", True, ["never_run"]), ("pre", False, ["skipped"])],
        ),
    ],
)
def test_plan_lists_the_blocks_of_each_scope(
    session: Session, clock: FakeClock, request_: RunRequest, expected: list[Any]
) -> None:
    """Each scope lists its blocks in run order with their reasons; unticked blocks are skipped."""
    assert plan_of(session, clock, TWO_BLOCKS, request_) == expected


def test_run_pipeline_leaves_up_to_date_blocks_unless_their_upstream_runs() -> None:
    """Under ``all`` an up-to-date block runs only when fed; other scopes run it; stale gives its reasons."""
    document = parse_document(canvas(SECOND_IMPORT, IMPORT_NODE, PREDICT_NODE, edges=(LINK,)))
    states = {"imp2": view("up_to_date"), "imp": view("stale", "params_changed"), "pre": view("up_to_date")}
    kinds = KindRegistry()
    entries = plan_entries(document, RunRequest(1, RunScope.ALL), states, PIPELINE_BLOCKS, kinds)
    assert [(entry.block_id, entry.will_run, entry.reasons) for entry in entries] == [
        ("imp2", False, ("up_to_date",)),
        ("imp", True, ("params_changed",)),
        ("pre", True, ("up_to_date", "upstream_will_run")),
    ]
    alone = plan_entries(document, RunRequest(1, RunScope.BLOCK, "imp2"), states, PIPELINE_BLOCKS, kinds)
    assert [(entry.block_id, entry.will_run) for entry in alone] == [("imp2", True)]


def test_flags_name_gpu_and_human_blocks() -> None:
    """A block whose activity kind can use a GPU is flagged; human blocks too; unknown kinds are ignored."""
    kinds = KindRegistry((replace(DATA_IMPORT, supports_gpu=True),))
    assert block_flags(IMPORT_MANIFEST, kinds) == BlockFlags(gpu=True)
    human = replace(IMPORT_MANIFEST, human=True, activity_kinds=("not.registered",))
    assert block_flags(human, kinds) == BlockFlags(human=True)
    assert block_flags(None, kinds) == BlockFlags()
    entry = plan_entries(
        parse_document(canvas(IMPORT_NODE)), RunRequest(1, RunScope.ALL), {}, PIPELINE_BLOCKS, kinds
    )[0]
    assert entry.to_json()["flags"] == {"gpu": True, "human": False, "weights": False, "licence": False}


def test_canvas_refusals(session: Session, clock: FakeClock) -> None:
    """No canvas or an old number conflicts; an invalid canvas or a bad scope is refused."""
    add_project(session, clock)
    assert refused(session, RunRequest(1, RunScope.ALL))[1]["latest_number"] is None
    add_canvas(session, clock, 1, TWO_BLOCKS)
    code, params = refused(session, RunRequest(2, RunScope.ALL))
    assert (code, params["latest_number"]) == ("pipeline_version_conflict", 1)
    for request, field_name in (
        (RunRequest(1, RunScope.BLOCK), "root_block_id"),
        (RunRequest(1, RunScope.FROM_HERE, "gone"), "root_block_id"),
        (RunRequest(1, RunScope.SELECTED), "block_ids"),
        (RunRequest(1, RunScope.SELECTED, block_ids=("imp", "gone")), "block_ids"),
    ):
        assert refused(session, request) == ("validation_error", {"field": field_name})
    add_canvas(session, clock, 2, canvas({"id": "x", "block": "later@1"}))
    code, params = refused(session, RunRequest(2, RunScope.ALL))
    assert code == "pipeline_invalid" and params["issues"]
    add_canvas(session, clock, 3, {"schema_version": 1, "nodes": "x"})
    assert refused(session, RunRequest(3, RunScope.ALL))[0] == "pipeline_invalid"


def test_active_run_refusals(session: Session, clock: FakeClock) -> None:
    """A running pipeline run refuses any run; an active block run refuses runs of its block only."""
    add_project(session, clock)
    add_canvas(session, clock, 1, canvas(IMPORT_NODE, SECOND_IMPORT))
    insert(session, block_run(PROJECT, clock, id="b1", block_id="imp", state="running"))
    assert refused(session, RunRequest(1, RunScope.ALL)) == (
        "block_run_active",
        {"block_id": "imp", "block_run_id": "b1"},
    )
    assert build_plan(session, PROJECT, RunRequest(1, RunScope.BLOCK, "imp2")).running == ("imp2",)
    insert(session, pipeline_run(PROJECT, clock))
    assert refused(session, RunRequest(1, RunScope.BLOCK, "imp2")) == (
        "pipeline_run_active",
        {"pipeline_run_id": "r1"},
    )


def test_input_refusals(session: Session, clock: FakeClock) -> None:
    """An unlinked required input, an upstream block without output, or invalid params are not ready."""
    add_project(session, clock)
    add_canvas(session, clock, 1, canvas(PREDICT_NODE))
    assert refused(session, RunRequest(1, RunScope.ALL)) == (
        "input_not_ready",
        {"block_id": "pre", "port": "items"},
    )
    add_canvas(session, clock, 2, TWO_BLOCKS)
    assert refused(session, RunRequest(2, RunScope.BLOCK, "pre"))[1] == {
        "block_id": "pre",
        "port": "items",
        "upstream_block_id": "imp",
    }
    add_canvas(session, clock, 3, canvas({**IMPORT_NODE, "params": {"job_size": 0}}))
    assert refused(session, RunRequest(3, RunScope.ALL)) == (
        "input_not_ready",
        {"block_id": "imp", "field": "job_size"},
    )


def test_block_checks_pass_upstream_outputs_to_checking_services(session: Session, clock: FakeClock) -> None:
    """A block fed by a done run is checked with that run; one fed by the plan is not ready; others skip."""
    add_project(session, clock)
    add_canvas(session, clock, 1, TWO_BLOCKS)
    outputs = {"items": {"task_ids": ["t1"]}}
    insert(session, block_run(PROJECT, clock, id="b1", block_id="imp", state="done", outputs=outputs))
    alone = block_checks(session, build_plan(session, PROJECT, RunRequest(1, RunScope.BLOCK, "pre")))
    assert [(check.request.block_id, check.upstream_ready) for check in alone] == [("pre", True)]
    upstream = alone[0].request.upstream[0]
    assert (upstream.port, upstream.block_run_id, upstream.outputs) == ("items", "b1", outputs)
    assert alone[0].request.run_input == {"params": {"model_id": "m1"}}
    both = block_checks(session, build_plan(session, PROJECT, RunRequest(1, RunScope.ALL)))
    service = CheckingService()
    run_block_checks(
        [*both, BlockCheck(replace(both[0].request, block_type="other"), True)], {"predict": service}
    )
    assert service.checked == [("pre", False)]
