"""Job stage and state transitions, assignees and listing."""

from sqlalchemy import select
from sqlalchemy.orm import Session

from vision_workflow_builder.projects.models import Clock
from vision_workflow_builder.projects.service import load_active_project, map_page
from vision_workflow_builder.storage.base import utc_now
from vision_workflow_builder.storage.pagination import DEFAULT_LIMIT, Page, paginate
from vision_workflow_builder.storage.project_tables import Job
from vision_workflow_builder.tasks.errors import TaskError, TaskErrorCode
from vision_workflow_builder.tasks.models import JobAction, JobStage, JobState, JobView
from vision_workflow_builder.tasks.service import load_task
from vision_workflow_builder.tasks.transitions import next_status
from vision_workflow_builder.tasks.validation import clean_assignee, clean_comment, invalid
from vision_workflow_builder.tasks.views import job_view

JOB_SORT_KEYS = {"sequence": Job.sequence, "updated_at": Job.updated_at}


def load_job(session: Session, job_id: str) -> Job:
    """Load a job row.

    Args:
        session: Database session.
        job_id: Job identifier.

    Returns:
        The job row.

    Raises:
        TaskError: With ``JOB_NOT_FOUND`` when it does not exist.
    """
    job = session.get(Job, job_id)
    if job is None:
        raise TaskError(TaskErrorCode.JOB_NOT_FOUND, f"job {job_id} does not exist", {"job_id": job_id})
    return job


def load_writable_job(session: Session, job_id: str) -> Job:
    """Load a job that may be changed: its project must not be archived.

    Args:
        session: Database session.
        job_id: Job identifier.

    Returns:
        The job row.

    Raises:
        TaskError: With ``JOB_NOT_FOUND`` when it does not exist.
        ProjectError: With ``PROJECT_ARCHIVED`` when its project is archived (read-only).
    """
    job = load_job(session, job_id)
    load_active_project(session, load_task(session, job.task_id).project_id)
    return job


class JobService:
    """Business rules for annotation jobs; every method takes the session of the caller."""

    def __init__(self, clock: Clock = utc_now) -> None:
        """Create the service.

        Args:
            clock: Source of the current time (replaceable in tests).
        """
        self._clock = clock

    def get_job(self, session: Session, job_id: str) -> JobView:
        """Read a job.

        Args:
            session: Read session.
            job_id: Job identifier.

        Returns:
            The job.

        Raises:
            TaskError: With ``JOB_NOT_FOUND`` when it does not exist.
        """
        return job_view(load_job(session, job_id))

    def apply_action(
        self, session: Session, job_id: str, action: JobAction, comment: str | None = None
    ) -> JobView:
        """Move a job along the transition table.

        Args:
            session: Write session.
            job_id: Job identifier.
            action: What is being done to the job.
            comment: Note kept with the job; required (non-blank) to reject.

        Returns:
            The updated job.

        Raises:
            TaskError: With ``JOB_NOT_FOUND``, ``INVALID_TRANSITION`` or ``VALIDATION`` (a
                rejection without a comment, or a comment that is too long).
            ProjectError: With ``PROJECT_ARCHIVED`` when the project is archived.
        """
        job = load_writable_job(session, job_id)
        text = clean_comment(comment)
        stage, state = next_status(JobStage(job.stage), JobState(job.state), action)
        if action is JobAction.REJECT and text is None:
            raise invalid("a rejection needs a comment", "comment")
        now = self._clock()
        if text is not None:
            job.comments = [*job.comments, {"at": now.isoformat(), "action": action.value, "text": text}]
        job.stage = stage.value
        job.state = state.value
        job.updated_at = now
        session.flush()
        return job_view(job)

    def set_assignee(self, session: Session, job_id: str, assignee: str | None) -> JobView:
        """Set or clear the free-text assignee of a job.

        Args:
            session: Write session.
            job_id: Job identifier.
            assignee: Name of the person; ``None`` or blank clears it.

        Returns:
            The updated job.

        Raises:
            TaskError: With ``JOB_NOT_FOUND`` or ``VALIDATION`` (name too long).
            ProjectError: With ``PROJECT_ARCHIVED`` when the project is archived.
        """
        job = load_writable_job(session, job_id)
        job.assignee = clean_assignee(assignee)
        job.updated_at = self._clock()
        session.flush()
        return job_view(job)

    def list_jobs(
        self,
        session: Session,
        task_id: str,
        *,
        stage: JobStage | None = None,
        state: JobState | None = None,
        assignee: str | None = None,
        unassigned: bool = False,
        sort: str = "sequence",
        descending: bool = False,
        limit: int = DEFAULT_LIMIT,
        cursor: str | None = None,
    ) -> Page:
        """List the jobs of a task with filters and cursor pagination.

        Args:
            session: Read session.
            task_id: Task identifier.
            stage: Only jobs in this stage when given.
            state: Only jobs in this state when given.
            assignee: Only jobs assigned to exactly this name when given.
            unassigned: Only jobs with no assignee (ignored when ``assignee`` is given).
            sort: ``sequence`` or ``updated_at``.
            descending: Whether to sort in descending order.
            limit: Page size.
            cursor: Cursor of the previous page.

        Returns:
            A page of ``JobView`` items.

        Raises:
            TaskError: With ``TASK_NOT_FOUND`` when the task does not exist.
        """
        load_task(session, task_id)
        query = select(Job).where(Job.task_id == task_id)
        if stage is not None:
            query = query.where(Job.stage == stage.value)
        if state is not None:
            query = query.where(Job.state == state.value)
        if assignee is not None:
            query = query.where(Job.assignee == assignee)
        elif unassigned:
            query = query.where(Job.assignee.is_(None))
        page = paginate(
            session,
            query,
            id_column=Job.id,
            sortable=JOB_SORT_KEYS,
            sort=sort,
            descending=descending,
            limit=limit,
            cursor=cursor,
        )
        return map_page(page, job_view)
