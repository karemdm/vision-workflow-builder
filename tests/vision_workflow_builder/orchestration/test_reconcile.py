"""Tests for vision_workflow_builder.orchestration.reconcile."""

from datetime import datetime
from typing import Any

from sqlalchemy.orm import Session
from tests.vision_workflow_builder.conftest import FakeClock
from tests.vision_workflow_builder.storage.test_project_tables import add_project
from tests.vision_workflow_builder.storage.test_run_tables import block_run, insert

from vision_workflow_builder.activities.models import Activity, ActivityPriority, ActivityStatus
from vision_workflow_builder.activities.sql_store import activity_values, insert_activity
from vision_workflow_builder.orchestration.reconcile import (
    ReconcileAction,
    ReconcileStep,
    activity_snapshot,
    find_linked_activity,
    plan_reconcile,
)
from vision_workflow_builder.pipeline.launch import BLOCK_RUN_PARAM


def activity_row(
    activity_id: str,
    created_at: datetime,
    status: ActivityStatus = ActivityStatus.RUNNING,
    project_id: str | None = "p-P",
    block_run_id: str | None = None,
    **changes: Any,
) -> Activity:
    """Build an activity as the runner stores it.

    Args:
        activity_id: Activity id.
        created_at: Submit time.
        status: Its status.
        project_id: Owning project.
        block_run_id: Block run named in its params, if any.
        **changes: Other fields to override.

    Returns:
        The activity.
    """
    params = {} if block_run_id is None else {BLOCK_RUN_PARAM: block_run_id}
    values: dict[str, Any] = {
        "id": activity_id,
        "kind": "data.import",
        "project_id": project_id,
        "queue": "io",
        "priority": ActivityPriority.NORMAL,
        "position": 0,
        "status": status,
        "created_at": created_at,
        "updated_at": created_at,
        "params": params,
    }
    return Activity(**(values | changes))


def add_activity(session: Session, activity: Activity) -> None:
    """Insert an activity row.

    Args:
        session: Open session.
        activity: The activity.
    """
    insert_activity(session, activity_values(activity))
    session.flush()


def test_activity_lookups(session: Session, clock: FakeClock) -> None:
    """A snapshot is the event shape; the newest activity of the project naming the run is linked."""
    add_project(session, clock)
    add_activity(session, activity_row("old", clock(), block_run_id="b1"))
    add_activity(session, activity_row("new", clock(), block_run_id="b1"))
    add_activity(session, activity_row("plain", clock()))
    add_activity(session, activity_row("elsewhere", clock(), project_id="p-other", block_run_id="b1"))
    snapshot = activity_snapshot(session, "new")
    assert snapshot is not None and snapshot["status"] == "running"
    assert snapshot["params"] == {BLOCK_RUN_PARAM: "b1"}
    assert activity_snapshot(session, "missing") is None
    linked = find_linked_activity(session, "p-P", "b1")
    assert linked is not None and linked["id"] == "new"
    assert find_linked_activity(session, "p-P", "b2") is None


def test_plan_decides_each_unfinished_run_in_order(session: Session, clock: FakeClock) -> None:
    """Missed ends and links, orphans, submits, then waiting runs; finished runs and actions are left."""
    project = add_project(session, clock).id
    add_activity(session, activity_row("a-done", clock(), ActivityStatus.DONE))
    add_activity(session, activity_row("a-live", clock(), ActivityStatus.WAITING))
    add_activity(session, activity_row("a-found", clock(), block_run_id="link"))
    runs = [
        block_run(project, clock, id="wait", state="waiting_deps"),
        block_run(project, clock, id="new", state="queued"),
        block_run(project, clock, id="lost", state="running"),
        block_run(project, clock, id="link", state="queued"),
        block_run(project, clock, id="ended", state="running", activity_id="a-done"),
        block_run(project, clock, id="live", state="queued", activity_id="a-live"),
        block_run(project, clock, id="gone", state="running", activity_id="a-missing"),
        block_run(project, clock, id="finished", state="done", activity_id="a-done"),
        block_run(project, clock, id="act", kind="action", action="export", block_id=None, state="queued"),
    ]
    insert(session, *runs)
    steps = plan_reconcile(session)
    assert [(step.block_run_id, step.action) for step in steps] == [
        ("link", ReconcileAction.LINK),
        ("ended", ReconcileAction.APPLY),
        ("lost", ReconcileAction.ORPHAN),
        ("gone", ReconcileAction.ORPHAN),
        ("new", ReconcileAction.RESUBMIT),
        ("wait", ReconcileAction.RELEASE),
        ("live", ReconcileAction.KEEP),
    ]
    activities = {step.block_run_id: step.activity for step in steps if step.activity is not None}
    assert {key: value["id"] for key, value in activities.items()} == {"link": "a-found", "ended": "a-done"}
    assert ReconcileStep("x", ReconcileAction.KEEP).activity is None
