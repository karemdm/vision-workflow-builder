"""Tests for vision_workflow_builder.orchestration.actions."""

from typing import Any

import pytest
from sqlalchemy.orm import Session
from tests.vision_workflow_builder.conftest import FakeClock
from tests.vision_workflow_builder.storage.test_project_tables import add_project
from tests.vision_workflow_builder.storage.test_run_tables import block_run, insert

from vision_workflow_builder.core.errors import AppError
from vision_workflow_builder.orchestration.actions import (
    ACTIONS,
    EXPORT_PREDICTION_RESULTS,
    list_run_rows,
    record_action,
)
from vision_workflow_builder.pipeline.run_states import BlockRunKind
from vision_workflow_builder.projects.errors import ProjectError
from vision_workflow_builder.workflow.hashing import hash_json

EXPORT = {"activity_id": "act-1", "format": "csv"}


def test_an_action_row_is_done_at_once_with_no_run_files(session: Session, clock: FakeClock) -> None:
    """The row follows the convention of 13 §2.4: owner block type, params in outputs, no activity."""
    project = add_project(session, clock)
    row = record_action(session, project.id, EXPORT_PREDICTION_RESULTS, "n7", EXPORT | {"extra": 1})
    assert (row.kind, row.state, row.action, row.block_id) == (
        "action",
        "done",
        EXPORT_PREDICTION_RESULTS,
        "n7",
    )
    assert (row.block_type, row.block_version, row.pipeline_run_id, row.activity_id) == (
        "predict",
        1,
        None,
        None,
    )
    assert row.outputs == {"params": EXPORT}
    assert row.params_hash == hash_json(EXPORT)
    assert (row.fingerprint, row.fingerprint_parts, row.error, row.adopted) == (None, {}, None, False)
    assert row.started_at == row.finished_at == row.created_at
    assert (row.bytes_input, row.bytes_output, row.bytes_tmp) == (0, 0, 0)
    assert len(row.id) == 8
    assert record_action(session, project.id, EXPORT_PREDICTION_RESULTS, None, EXPORT).block_id is None


def test_actions_and_block_runs_list_together(session: Session, clock: FakeClock) -> None:
    """One query pages both kinds newest first, and ``kind`` and ``block_id`` narrow it."""
    project = add_project(session, clock)
    other = add_project(session, clock, "Q")
    insert(
        session,
        block_run(project.id, clock, id="b1", block_id="n1"),
        block_run(other.id, clock, id="b9"),
    )
    first = record_action(session, project.id, EXPORT_PREDICTION_RESULTS, "n1", EXPORT)
    first.created_at = clock()
    insert(session, block_run(project.id, clock, id="b2", block_id="n2"))
    last = record_action(session, project.id, EXPORT_PREDICTION_RESULTS, None, EXPORT)
    last.created_at = clock()
    session.flush()

    page = list_run_rows(session, project.id)
    assert [row.id for row in page.items] == [last.id, "b2", first.id, "b1"]
    assert page.total == 4
    assert [row.id for row in list_run_rows(session, project.id, kind=BlockRunKind.ACTION).items] == [
        last.id,
        first.id,
    ]
    assert [row.id for row in list_run_rows(session, project.id, kind=BlockRunKind.BLOCK).items] == [
        "b2",
        "b1",
    ]
    assert [row.id for row in list_run_rows(session, project.id, block_id="n1").items] == [first.id, "b1"]
    head = list_run_rows(session, project.id, limit=3)
    tail = list_run_rows(session, project.id, limit=3, cursor=head.next_cursor)
    assert [row.id for row in tail.items] == ["b1"] and tail.next_cursor is None


def test_unknown_project_archived_project_and_unknown_action_are_refused(
    session: Session, clock: FakeClock
) -> None:
    """Refusals write no row: 404 and 409 for the project, 404 ``action_not_found`` for the name."""
    project = add_project(session, clock)
    with pytest.raises(AppError) as unknown:
        record_action(session, project.id, "nothing", None, {})
    assert (unknown.value.code, unknown.value.params) == ("action_not_found", {"action": "nothing"})
    with pytest.raises(ProjectError) as missing:
        record_action(session, "p-none", EXPORT_PREDICTION_RESULTS, None, EXPORT)
    assert missing.value.code == "project_not_found"
    project.archived_at = clock()
    with pytest.raises(ProjectError) as archived:
        record_action(session, project.id, EXPORT_PREDICTION_RESULTS, None, EXPORT)
    assert archived.value.code == "project_archived"
    assert list_run_rows(session, project.id).total == 0


@pytest.mark.parametrize(
    ("block_id", "params", "field"),
    [
        (None, {"format": "csv"}, "params.activity_id"),
        (None, {"activity_id": "", "format": "csv"}, "params.activity_id"),
        (None, {"activity_id": 3, "format": "csv"}, "params.activity_id"),
        (None, {"activity_id": "a"}, "params.format"),
        (None, {"activity_id": "a", "format": "xlsx"}, "params.format"),
        ("", EXPORT, "params.block_id"),
    ],
)
def test_invalid_parameters_are_refused(
    session: Session, clock: FakeClock, block_id: str | None, params: dict[str, Any], field: str
) -> None:
    """A missing or wrong parameter, or an empty node id, is a 422 ``validation_error`` naming it."""
    project = add_project(session, clock)
    with pytest.raises(AppError) as error:
        record_action(session, project.id, EXPORT_PREDICTION_RESULTS, block_id, params)
    assert (error.value.code, error.value.params) == ("validation_error", {"field": field})
    assert set(ACTIONS) == {EXPORT_PREDICTION_RESULTS}
