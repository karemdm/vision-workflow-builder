"""Task, item and annotation job endpoints.

Handlers are plain functions so FastAPI runs them in worker threads: they wait for database commits.
Domain errors become the ``{code, detail, params}`` envelope through the app's exception handlers.
"""

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query

from vision_workflow_builder.storage.pagination import DEFAULT_LIMIT, MAX_LIMIT
from vision_workflow_builder.tasks.jobs import JobService
from vision_workflow_builder.tasks.models import JobStage, JobState
from vision_workflow_builder.tasks.service import TaskService
from vision_workflow_builder.web.database import WorkspaceDatabase
from vision_workflow_builder.web.dependencies import get_database
from vision_workflow_builder.web.project_schemas import (
    AssigneeRequest,
    ItemResponse,
    JobActionRequest,
    JobResponse,
    Paged,
    TaskResponse,
    page_of,
)

TaskSortKey = Literal["name", "created_at"]
JobSortKey = Literal["sequence", "updated_at"]
SortOrder = Literal["asc", "desc"]

router = APIRouter(prefix="/api/v1", tags=["tasks"])
TASKS = TaskService()
JOBS = JobService()
Database = Annotated[WorkspaceDatabase, Depends(get_database)]
PageLimit = Annotated[int, Query(ge=1, le=MAX_LIMIT)]


@router.get("/projects/{project_id}/tasks")
def list_tasks(
    project_id: str,
    database: Database,
    sort: TaskSortKey = "created_at",
    order: SortOrder = "desc",
    limit: PageLimit = DEFAULT_LIMIT,
    cursor: str | None = None,
) -> Paged[TaskResponse]:
    """List the tasks of a project with cursor pagination.

    Args:
        project_id: Identifier of the project.
        database: Workspace database.
        sort: Sort key.
        order: ``asc`` or ``desc``.
        limit: Page size.
        cursor: Cursor from the previous page.

    Returns:
        The page.
    """
    page = database.read(
        lambda session: TASKS.list_tasks(
            session, project_id, sort=sort, descending=order == "desc", limit=limit, cursor=cursor
        )
    )
    return page_of(page, TaskResponse)


@router.get("/tasks/{task_id}")
def get_task(task_id: str, database: Database) -> TaskResponse:
    """Read one task.

    Args:
        task_id: Identifier of the task.
        database: Workspace database.

    Returns:
        The task.
    """
    view = database.read(lambda session: TASKS.get_task(session, task_id))
    return TaskResponse.model_validate(view, from_attributes=True)


@router.get("/tasks/{task_id}/items")
def list_items(
    task_id: str,
    database: Database,
    job_id: str | None = None,
    order: SortOrder = "asc",
    limit: PageLimit = DEFAULT_LIMIT,
    cursor: str | None = None,
) -> Paged[ItemResponse]:
    """List the items of a task (or of one of its jobs) by position.

    Args:
        task_id: Identifier of the task.
        database: Workspace database.
        job_id: Only the items covered by this job.
        order: ``asc`` or ``desc`` by position.
        limit: Page size.
        cursor: Cursor from the previous page.

    Returns:
        The page.
    """
    page = database.read(
        lambda session: TASKS.list_items(
            session, task_id, job_id=job_id, descending=order == "desc", limit=limit, cursor=cursor
        )
    )
    return page_of(page, ItemResponse)


@router.get("/tasks/{task_id}/jobs")
def list_jobs(
    task_id: str,
    database: Database,
    stage: JobStage | None = None,
    state: JobState | None = None,
    assignee: str | None = None,
    unassigned: bool = False,
    sort: JobSortKey = "sequence",
    order: SortOrder = "asc",
    limit: PageLimit = DEFAULT_LIMIT,
    cursor: str | None = None,
) -> Paged[JobResponse]:
    """List the annotation jobs of a task with filters and cursor pagination.

    Args:
        task_id: Identifier of the task.
        database: Workspace database.
        stage: Only jobs in this stage.
        state: Only jobs in this state.
        assignee: Only jobs assigned to exactly this name.
        unassigned: Only jobs with no assignee (ignored when ``assignee`` is given).
        sort: Sort key.
        order: ``asc`` or ``desc``.
        limit: Page size.
        cursor: Cursor from the previous page.

    Returns:
        The page.
    """
    page = database.read(
        lambda session: JOBS.list_jobs(
            session,
            task_id,
            stage=stage,
            state=state,
            assignee=assignee,
            unassigned=unassigned,
            sort=sort,
            descending=order == "desc",
            limit=limit,
            cursor=cursor,
        )
    )
    return page_of(page, JobResponse)


@router.get("/jobs/{job_id}")
def get_job(job_id: str, database: Database) -> JobResponse:
    """Read one annotation job.

    Args:
        job_id: Identifier of the job.
        database: Workspace database.

    Returns:
        The job.
    """
    view = database.read(lambda session: JOBS.get_job(session, job_id))
    return JobResponse.model_validate(view, from_attributes=True)


@router.post("/jobs/{job_id}/actions")
def apply_job_action(job_id: str, body: JobActionRequest, database: Database) -> JobResponse:
    """Move a job along the transition table (start, finish, accept or reject).

    Args:
        job_id: Identifier of the job.
        body: The action and an optional comment (required to reject).
        database: Workspace database.

    Returns:
        The updated job.
    """
    view = database.write(lambda session: JOBS.apply_action(session, job_id, body.action, body.comment))
    return JobResponse.model_validate(view, from_attributes=True)


@router.patch("/jobs/{job_id}")
def set_job_assignee(job_id: str, body: AssigneeRequest, database: Database) -> JobResponse:
    """Set or clear the assignee of a job.

    Args:
        job_id: Identifier of the job.
        body: The assignee.
        database: Workspace database.

    Returns:
        The updated job.
    """
    view = database.write(lambda session: JOBS.set_assignee(session, job_id, body.assignee))
    return JobResponse.model_validate(view, from_attributes=True)
