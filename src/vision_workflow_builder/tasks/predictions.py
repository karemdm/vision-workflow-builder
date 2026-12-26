"""Start a prediction: resolve a scope of imported data to items, check the workflow, queue the run.

A prediction is a ``workflow.run`` activity started from the Predict page. The client names a scope
(a task, a job or a list of item ids) and the server turns it into item ids in position order, so the
client never pages thousands of ids. The workflow version must have an Output block, because the
Predict page shows and exports the report that block builds.
"""

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any, Literal

from sqlalchemy import select
from sqlalchemy.orm import Session

from vision_workflow_builder.activities.models import Activity
from vision_workflow_builder.activities.runner import ActivityRunner
from vision_workflow_builder.projects.service import load_active_project
from vision_workflow_builder.projects.workflow_versions import WorkflowVersionService
from vision_workflow_builder.storage.blobs import BlobStore
from vision_workflow_builder.storage.project_tables import Item, Job, Task
from vision_workflow_builder.tasks.errors import TaskError, TaskErrorCode
from vision_workflow_builder.tasks.workflow_runs import MAX_ITEMS_PER_RUN, invalid, submit_workflow_run

ScopeKind = Literal["task", "job", "items"]
OUTPUT_BLOCK_PREFIX = "output@"


@dataclass(frozen=True)
class ResolvedScope:
    """A scope turned into item ids.

    Attributes:
        summary: ``{kind, id, label}`` stored in the activity so the runs list can name the run.
        item_ids: Item ids in run order.
    """

    summary: dict[str, Any]
    item_ids: list[str]


def has_output_block(document: dict[str, Any]) -> bool:
    """Tell whether a workflow document has an Output block.

    Args:
        document: Workflow document of a saved version.

    Returns:
        ``True`` when a node uses the ``output`` block type (any version).
    """
    return any(
        str(node.get("block", "")).startswith(OUTPUT_BLOCK_PREFIX) for node in document.get("nodes", [])
    )


def task_item_ids(session: Session, task_id: str, start: int = 0, count: int | None = None) -> list[str]:
    """Read item ids of a task in position order, up to one more than a run can hold.

    Args:
        session: Read session.
        task_id: Task whose items are read.
        start: First position to include.
        count: Number of positions to include; all from ``start`` when ``None``.

    Returns:
        The ids, at most ``MAX_ITEMS_PER_RUN + 1`` (so the caller can detect an oversized scope).
    """
    query = select(Item.id).where(Item.task_id == task_id, Item.position >= start)
    if count is not None:
        query = query.where(Item.position < start + count)
    return list(session.scalars(query.order_by(Item.position).limit(MAX_ITEMS_PER_RUN + 1)))


def resolve_scope(
    session: Session,
    project_id: str,
    kind: ScopeKind,
    task_id: str | None = None,
    job_id: str | None = None,
    item_ids: Sequence[str] | None = None,
) -> ResolvedScope:
    """Turn a scope into item ids in position order.

    Args:
        session: Read session.
        project_id: Project that owns the data.
        kind: ``task``, ``job`` or ``items``.
        task_id: Task, for ``task`` scopes.
        job_id: Job, for ``job`` scopes.
        item_ids: Item ids, for ``items`` scopes (kept in the order given).

    Returns:
        The summary and the ids.

    Raises:
        TaskError: ``task_not_found`` or ``job_not_found`` (404) when the task or job is not in the
            project; ``validation_error`` (422) when the scope names nothing or the field of its kind
            is missing.
    """
    if kind == "task":
        task = session.scalar(select(Task).where(Task.id == (task_id or ""), Task.project_id == project_id))
        if task is None:
            raise TaskError(TaskErrorCode.TASK_NOT_FOUND, f"no task {task_id}", {"task_id": task_id})
        ids = task_item_ids(session, task.id)
        return ResolvedScope({"kind": kind, "id": task.id, "label": task.name}, ids)
    if kind == "job":
        row = session.execute(
            select(Job, Task.name)
            .join(Task, Task.id == Job.task_id)
            .where(Job.id == (job_id or ""), Task.project_id == project_id)
        ).first()
        if row is None:
            raise TaskError(TaskErrorCode.JOB_NOT_FOUND, f"no job {job_id}", {"job_id": job_id})
        job, task_name = row
        ids = task_item_ids(session, job.task_id, job.start_position, job.item_count)
        label = f"{task_name} / {job.sequence + 1}"
        return ResolvedScope({"kind": kind, "id": job.id, "label": label}, ids)
    given = list(dict.fromkeys(item_ids or []))
    return ResolvedScope({"kind": kind, "id": None, "label": f"{len(given)} items"}, given)


def submit_prediction(
    runner: ActivityRunner,
    session: Session,
    blobs: BlobStore,
    project_id: str,
    version_number: int | None,
    kind: ScopeKind,
    task_id: str | None = None,
    job_id: str | None = None,
    item_ids: Sequence[str] | None = None,
) -> Activity:
    """Check the project, the workflow version and the scope, then queue a ``workflow.run`` activity.

    Args:
        runner: Activity runner of the server.
        session: Read session.
        blobs: Blob store.
        project_id: Project that owns the workflow and the data.
        version_number: Saved workflow version to run; the latest when ``None``.
        kind: Scope kind: ``task``, ``job`` or ``items``.
        task_id: Task, for ``task`` scopes.
        job_id: Job, for ``job`` scopes.
        item_ids: Item ids, for ``items`` scopes.

    Returns:
        The waiting activity; its params hold the version number, the item count and the ``scope``.

    Raises:
        ProjectError: ``project_not_found``, ``project_archived`` or ``workflow_version_not_found``.
        TaskError: ``prediction_no_output`` when the version has no Output block; the errors of
            ``resolve_scope``; ``validation_error`` for an empty or oversized scope.
        ModelError: ``model_not_found`` when a Detect node names an unknown model.
    """
    load_active_project(session, project_id)
    versions = WorkflowVersionService()
    version = (
        versions.latest(session, project_id)
        if version_number is None
        else versions.get(session, project_id, version_number)
    )
    if not has_output_block(version.document or {}):
        raise TaskError(
            TaskErrorCode.PREDICTION_NO_OUTPUT,
            f"workflow version {version.number} has no Output block",
            {"version_number": version.number},
        )
    scope = resolve_scope(session, project_id, kind, task_id, job_id, item_ids)
    if not scope.item_ids:
        raise invalid("the scope has no items", "scope")
    return submit_workflow_run(
        runner,
        session,
        blobs,
        project_id,
        version.number,
        scope.item_ids,
        summary_extra={"scope": scope.summary},
    )
