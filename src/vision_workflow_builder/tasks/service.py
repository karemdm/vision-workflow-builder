"""Create tasks from items, split them into jobs, and list tasks and items."""

from collections.abc import Sequence
from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from vision_workflow_builder.projects.models import Clock
from vision_workflow_builder.projects.service import load_active_project, load_project, map_page
from vision_workflow_builder.projects.validation import clean_name
from vision_workflow_builder.storage.base import utc_now
from vision_workflow_builder.storage.ids import new_id
from vision_workflow_builder.storage.pagination import DEFAULT_LIMIT, Page, paginate
from vision_workflow_builder.storage.project_tables import Item, Job, Task, Video
from vision_workflow_builder.tasks.errors import TaskError, TaskErrorCode
from vision_workflow_builder.tasks.models import (
    JOB_SIZE,
    ItemSpec,
    NewTask,
    SourceKind,
    TaskView,
    VideoSpec,
)
from vision_workflow_builder.tasks.splitting import order_items, segment_key, split_into_jobs
from vision_workflow_builder.tasks.task_bytes import added_blob_bytes, distinct_blob_sizes
from vision_workflow_builder.tasks.transitions import INITIAL_STATUS
from vision_workflow_builder.tasks.validation import check_new_task
from vision_workflow_builder.tasks.views import item_view, job_view, task_view

TASK_SORT_KEYS = {"name": Task.name, "created_at": Task.created_at}
ITEM_SORT_KEYS = {"position": Item.position}


def load_task(session: Session, task_id: str) -> Task:
    """Load a task row.

    Args:
        session: Database session.
        task_id: Task identifier.

    Returns:
        The task row.

    Raises:
        TaskError: With ``TASK_NOT_FOUND`` when it does not exist.
    """
    task = session.get(Task, task_id)
    if task is None:
        raise TaskError(TaskErrorCode.TASK_NOT_FOUND, f"task {task_id} does not exist", {"task_id": task_id})
    return task


def end_of_task(session: Session, task_id: str) -> tuple[int, int]:
    """Find where new items and jobs go at the end of a task.

    Args:
        session: Database session.
        task_id: Task identifier.

    Returns:
        The position after the last item and the sequence after the last job (0 and 0 for an empty task).
    """
    last_position = session.scalar(select(func.max(Item.position)).where(Item.task_id == task_id))
    last_sequence = session.scalar(select(func.max(Job.sequence)).where(Job.task_id == task_id))
    return (
        0 if last_position is None else last_position + 1,
        0 if last_sequence is None else last_sequence + 1,
    )


class TaskService:
    """Business rules for tasks and their items; every method takes the session of the caller."""

    def __init__(self, clock: Clock = utc_now) -> None:
        """Create the service.

        Args:
            clock: Source of the current time (replaceable in tests).
        """
        self._clock = clock

    def create_task(
        self,
        session: Session,
        project_id: str,
        name: str,
        source_kind: SourceKind,
        items: Sequence[ItemSpec],
        videos: Sequence[VideoSpec] = (),
        job_size: int = JOB_SIZE,
        task_id: str | None = None,
    ) -> NewTask:
        """Create a task with its items and split it into jobs.

        Frames of a video are ordered by frame index and fill consecutive jobs; a job never mixes
        images with frames or frames of two videos.

        Args:
            session: Write session.
            project_id: Project the task belongs to; it must be active.
            name: Name of the task.
            source_kind: Where the data came from.
            items: Images and frames of the task.
            videos: Source videos referenced by the frames.
            job_size: Maximum items per job (default ``JOB_SIZE``).
            task_id: Identifier to use instead of a random one (lets an import be applied once).

        Returns:
            The task and its jobs in order.

        Raises:
            ProjectError: If the project is missing or archived, or the name is invalid.
            TaskError: With ``VALIDATION`` when the items or the job size are not valid.
        """
        load_active_project(session, project_id)
        clean = clean_name(name, "task")
        check_new_task(items, videos, job_size)
        now = self._clock()
        task = Task(
            id=task_id or new_id(),
            project_id=project_id,
            name=clean,
            source_kind=source_kind.value,
            job_size=job_size,
            item_count=len(items),
            blob_bytes=sum(distinct_blob_sizes(items).values()),
            created_at=now,
            updated_at=now,
        )
        session.add(task)
        session.flush()
        video_ids = self._add_videos(session, task.id, videos, now)
        session.flush()
        jobs = self._add_items_and_jobs(session, task, items, video_ids, now)
        return NewTask(task_view(task), tuple(job_view(job) for job in jobs))

    def append_items(
        self,
        session: Session,
        task_id: str,
        items: Sequence[ItemSpec],
        videos: Sequence[VideoSpec] = (),
    ) -> NewTask:
        """Add items at the end of an existing task, in new jobs after its last one.

        The items already there keep their positions, and so do the jobs: new positions continue after the
        last one, new jobs continue the sequence and have at most the task's ``job_size`` items (a job
        never mixes images with frames or frames of two videos, as in ``create_task``).

        Args:
            session: Write session.
            task_id: Task to add to; its project must be active.
            items: Images and frames to add.
            videos: Source videos referenced by the frames.

        Returns:
            The task, as updated, and only the jobs created now.

        Raises:
            ProjectError: If the project is missing or archived.
            TaskError: With ``TASK_NOT_FOUND`` when the task does not exist, ``VALIDATION`` when the items
                are not valid.
        """
        task = load_task(session, task_id)
        load_active_project(session, task.project_id)
        check_new_task(items, videos, task.job_size)
        now = self._clock()
        video_ids = self._add_videos(session, task.id, videos, now)
        session.flush()
        first_position, first_sequence = end_of_task(session, task.id)
        task.blob_bytes += added_blob_bytes(session, task.id, distinct_blob_sizes(items))
        jobs = self._add_items_and_jobs(session, task, items, video_ids, now, first_position, first_sequence)
        task.item_count += len(items)
        task.updated_at = now
        session.flush()
        return NewTask(task_view(task), tuple(job_view(job) for job in jobs))

    @staticmethod
    def _add_items_and_jobs(
        session: Session,
        task: Task,
        items: Sequence[ItemSpec],
        video_ids: dict[str, str],
        now: datetime,
        first_position: int = 0,
        first_sequence: int = 0,
    ) -> list[Job]:
        """Insert items from ``first_position`` and the jobs that cover them from ``first_sequence``.

        Args:
            session: Write session.
            task: The task row.
            items: Items to add, in input order (frames are ordered by frame index).
            video_ids: The identifier of each video by its request key.
            now: Creation time.
            first_position: Position of the first new item.
            first_sequence: Sequence of the first new job.

        Returns:
            The new job rows, in order.
        """
        ordered = order_items(items)
        session.add_all(
            Item(
                id=new_id(),
                task_id=task.id,
                kind=spec.kind.value,
                position=first_position + offset,
                blob_hash=spec.blob_hash,
                size_bytes=spec.size_bytes,
                source_path=spec.source_path,
                source_name=spec.source_name,
                video_id=video_ids.get(spec.video_key) if spec.video_key is not None else None,
                frame_index=spec.frame_index,
                timestamp_seconds=spec.timestamp_seconds,
                predict_only=spec.predict_only,
                created_at=now,
                updated_at=now,
            )
            for offset, spec in enumerate(ordered)
        )
        ranges = split_into_jobs([segment_key(spec) for spec in ordered], task.job_size)
        stage, state = INITIAL_STATUS
        jobs = [
            Job(
                id=new_id(),
                task_id=task.id,
                sequence=first_sequence + offset,
                start_position=first_position + job_range.start,
                item_count=job_range.count,
                stage=stage.value,
                state=state.value,
                assignee=None,
                comments=[],
                created_at=now,
                updated_at=now,
            )
            for offset, job_range in enumerate(ranges)
        ]
        session.add_all(jobs)
        session.flush()
        return jobs

    def get_task(self, session: Session, task_id: str) -> TaskView:
        """Read a task.

        Args:
            session: Read session.
            task_id: Task identifier.

        Returns:
            The task.

        Raises:
            TaskError: With ``TASK_NOT_FOUND`` when it does not exist.
        """
        return task_view(load_task(session, task_id))

    def list_tasks(
        self,
        session: Session,
        project_id: str,
        *,
        sort: str = "created_at",
        descending: bool = False,
        limit: int = DEFAULT_LIMIT,
        cursor: str | None = None,
    ) -> Page:
        """List the tasks of a project with cursor pagination.

        A task whose import has not completed (``item_count`` 0, see ``tasks/import_rows.py``) is left out.

        Args:
            session: Read session.
            project_id: Project identifier.
            sort: ``name`` or ``created_at``.
            descending: Whether to sort in descending order.
            limit: Page size.
            cursor: Cursor of the previous page.

        Returns:
            A page of ``TaskView`` items.

        Raises:
            ProjectError: With ``PROJECT_NOT_FOUND`` when the project does not exist.
        """
        load_project(session, project_id)
        page = paginate(
            session,
            select(Task).where(Task.project_id == project_id, Task.item_count > 0),
            id_column=Task.id,
            sortable=TASK_SORT_KEYS,
            sort=sort,
            descending=descending,
            limit=limit,
            cursor=cursor,
        )
        return map_page(page, task_view)

    def list_items(
        self,
        session: Session,
        task_id: str,
        *,
        job_id: str | None = None,
        descending: bool = False,
        limit: int = DEFAULT_LIMIT,
        cursor: str | None = None,
    ) -> Page:
        """List the items of a task (or of one of its jobs) in order, with cursor pagination.

        Items an import is still adding (from ``item_count`` on, see ``tasks/import_rows.py``) are left out.

        Args:
            session: Read session.
            task_id: Task identifier.
            job_id: Only the items covered by this job when given.
            descending: Whether to list from the last item.
            limit: Page size.
            cursor: Cursor of the previous page.

        Returns:
            A page of ``ItemView`` items sorted by position.

        Raises:
            TaskError: If the task does not exist, or the job is not a job of the task.
        """
        task = load_task(session, task_id)
        query = select(Item).where(Item.task_id == task_id, Item.position < task.item_count)
        if job_id is not None:
            job = session.get(Job, job_id)
            if job is None or job.task_id != task_id:
                raise TaskError(
                    TaskErrorCode.JOB_NOT_FOUND, f"job {job_id} is not in this task", {"job_id": job_id}
                )
            query = query.where(
                Item.position >= job.start_position, Item.position < job.start_position + job.item_count
            )
        page = paginate(
            session,
            query,
            id_column=Item.id,
            sortable=ITEM_SORT_KEYS,
            sort="position",
            descending=descending,
            limit=limit,
            cursor=cursor,
        )
        return map_page(page, item_view)

    @staticmethod
    def _add_videos(
        session: Session, task_id: str, videos: Sequence[VideoSpec], now: datetime
    ) -> dict[str, str]:
        """Insert the source videos of a task.

        Args:
            session: Write session.
            task_id: Task identifier.
            videos: Videos to insert.
            now: Creation time.

        Returns:
            The identifier of each video by its request key.
        """
        ids: dict[str, str] = {}
        for video in videos:
            row = Video(
                id=new_id(),
                task_id=task_id,
                blob_hash=video.blob_hash,
                size_bytes=video.size_bytes,
                source_name=video.source_name,
                duration_seconds=video.duration_seconds,
                created_at=now,
                updated_at=now,
            )
            session.add(row)
            ids[video.key] = row.id
        return ids
