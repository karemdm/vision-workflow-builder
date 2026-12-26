"""Activity endpoints: list, read, cancel, move, resume and discard.

Handlers are plain functions so FastAPI runs them in worker threads: they wait for database commits.
Activity errors become the ``{code, detail, params}`` envelope through the app's exception handlers.
"""

from datetime import datetime
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, Query
from pydantic import Field

from vision_workflow_builder.activities.models import (
    Activity,
    ActivityPriority,
    ActivityStatus,
    ResumeLevel,
    activity_to_dict,
)
from vision_workflow_builder.activities.runner import ActivityRunner
from vision_workflow_builder.activities.sql_store import SqlActivityStore
from vision_workflow_builder.storage.pagination import DEFAULT_LIMIT, MAX_LIMIT
from vision_workflow_builder.web.dependencies import get_activity_runner, get_activity_store
from vision_workflow_builder.web.schemas import StrictModel

SortKey = Literal["created_at", "updated_at", "position", "priority"]
SortOrder = Literal["asc", "desc"]

router = APIRouter(prefix="/api/v1/activities", tags=["activities"])


class ActivityResponse(StrictModel):
    """An activity as the API shows it.

    Attributes:
        id: Unique identifier.
        kind: What the activity does.
        project_id: Project it belongs to, if any.
        queue: Queue it runs in, e.g. ``cpu`` or ``gpu:0``.
        priority: Scheduling priority.
        position: Order within its queue.
        status: Lifecycle state.
        created_at: Submit time (UTC).
        updated_at: Time of the last change (UTC).
        progress: Fraction done, from 0 to 1.
        message: Latest status message.
        after: Activity it waits for, if any.
        resumable: How much progress survives an interruption.
        cancel_requested: Whether a cancel is pending for a running activity.
        result: Result of a finished activity.
        error: Error of a failed activity.
        params: Parameters of the worker.
    """

    id: str
    kind: str
    project_id: str | None
    queue: str
    priority: ActivityPriority
    position: int
    status: ActivityStatus
    created_at: datetime
    updated_at: datetime
    progress: float
    message: str
    after: str | None
    resumable: ResumeLevel
    cancel_requested: bool
    result: dict[str, Any] | None
    error: dict[str, Any] | None
    params: dict[str, Any]


class ActivityPage(StrictModel):
    """One page of activities.

    Attributes:
        items: Activities of the page.
        next_cursor: Cursor of the next page, ``None`` on the last page.
        total: Number of matching activities (capped).
        total_is_estimate: Whether ``total`` hit the cap.
    """

    items: list[ActivityResponse]
    next_cursor: str | None
    total: int
    total_is_estimate: bool


class MoveRequest(StrictModel):
    """New place of a waiting activity.

    Attributes:
        position: Zero-based index among the waiting activities of its queue; past the end moves it last.
        queue: Queue the client dropped it in; refused when it is not the activity's queue.
    """

    position: Annotated[int, Field(ge=0)]
    queue: str | None = None


def to_response(activity: Activity) -> ActivityResponse:
    """Convert an activity to its response model.

    Args:
        activity: Activity.

    Returns:
        The response model.
    """
    return ActivityResponse.model_validate(activity_to_dict(activity))


@router.get("")
def list_activities(
    store: Annotated[SqlActivityStore, Depends(get_activity_store)],
    status: Annotated[list[ActivityStatus] | None, Query()] = None,
    queue: str | None = None,
    project_id: str | None = None,
    kind: Annotated[list[str] | None, Query()] = None,
    sort: SortKey = "created_at",
    order: SortOrder = "desc",
    limit: Annotated[int, Query(ge=1, le=MAX_LIMIT)] = DEFAULT_LIMIT,
    cursor: str | None = None,
) -> ActivityPage:
    """List activities with cursor pagination.

    Args:
        store: Activity store.
        status: Only these states (repeat the parameter for several).
        queue: Only this queue.
        project_id: Only this project.
        kind: Only these kinds, e.g. ``workflow.run`` (repeat the parameter for several).
        sort: Sort key.
        order: ``asc`` or ``desc``.
        limit: Page size.
        cursor: Cursor from the previous page.

    Returns:
        The page.
    """
    page = store.page(
        statuses=status,
        queue=queue,
        project_id=project_id,
        kinds=kind,
        sort=sort,
        descending=order == "desc",
        limit=limit,
        cursor=cursor,
    )
    items = [to_response(activity) for activity in page.items]
    return ActivityPage(
        items=items, next_cursor=page.next_cursor, total=page.total, total_is_estimate=page.total_is_estimate
    )


@router.get("/{activity_id}")
def get_activity(
    activity_id: str, runner: Annotated[ActivityRunner, Depends(get_activity_runner)]
) -> ActivityResponse:
    """Read one activity.

    Args:
        activity_id: Identifier of the activity.
        runner: Activity runner.

    Returns:
        The activity.
    """
    return to_response(runner.get(activity_id))


@router.post("/{activity_id}/cancel")
def cancel_activity(
    activity_id: str, runner: Annotated[ActivityRunner, Depends(get_activity_runner)]
) -> ActivityResponse:
    """Cancel an activity; a running one keeps ``running`` with ``cancel_requested`` until its worker stops.

    Args:
        activity_id: Identifier of the activity.
        runner: Activity runner.

    Returns:
        The updated activity.
    """
    return to_response(runner.cancel(activity_id))


@router.patch("/{activity_id}/position")
def move_activity(
    activity_id: str, body: MoveRequest, runner: Annotated[ActivityRunner, Depends(get_activity_runner)]
) -> ActivityResponse:
    """Move a waiting activity inside its queue.

    Args:
        activity_id: Identifier of the activity.
        body: New place.
        runner: Activity runner.

    Returns:
        The moved activity.
    """
    return to_response(runner.move(activity_id, body.position, body.queue))


@router.post("/{activity_id}/resume")
def resume_activity(
    activity_id: str, runner: Annotated[ActivityRunner, Depends(get_activity_runner)]
) -> ActivityResponse:
    """Put an interrupted activity, or a cancelled one that keeps its progress, back in its queue.

    Args:
        activity_id: Identifier of the activity.
        runner: Activity runner.

    Returns:
        The waiting activity.
    """
    return to_response(runner.resume(activity_id))


@router.post("/{activity_id}/discard")
def discard_activity(
    activity_id: str, runner: Annotated[ActivityRunner, Depends(get_activity_runner)]
) -> ActivityResponse:
    """Give up an interrupted activity.

    Args:
        activity_id: Identifier of the activity.
        runner: Activity runner.

    Returns:
        The cancelled activity.
    """
    return to_response(runner.discard(activity_id))
