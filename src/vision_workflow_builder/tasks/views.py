"""Conversion of task, job and item rows into immutable views."""

from vision_workflow_builder.storage.project_tables import Item, Job, Task
from vision_workflow_builder.tasks.models import (
    ItemKind,
    ItemView,
    JobComment,
    JobStage,
    JobState,
    JobView,
    SourceKind,
    TaskView,
)


def task_view(task: Task) -> TaskView:
    """Build the view of a task row.

    Args:
        task: Task row.

    Returns:
        The immutable view.
    """
    return TaskView(
        id=task.id,
        project_id=task.project_id,
        name=task.name,
        source_kind=SourceKind(task.source_kind),
        job_size=task.job_size,
        item_count=task.item_count,
        created_at=task.created_at,
        updated_at=task.updated_at,
    )


def job_view(job: Job) -> JobView:
    """Build the view of a job row.

    Args:
        job: Job row.

    Returns:
        The immutable view.
    """
    return JobView(
        id=job.id,
        task_id=job.task_id,
        sequence=job.sequence,
        start_position=job.start_position,
        item_count=job.item_count,
        stage=JobStage(job.stage),
        state=JobState(job.state),
        assignee=job.assignee,
        comments=tuple(JobComment(entry["at"], entry["action"], entry["text"]) for entry in job.comments),
        created_at=job.created_at,
        updated_at=job.updated_at,
    )


def item_view(item: Item) -> ItemView:
    """Build the view of an item row.

    Args:
        item: Item row.

    Returns:
        The immutable view.
    """
    return ItemView(
        id=item.id,
        task_id=item.task_id,
        kind=ItemKind(item.kind),
        position=item.position,
        blob_hash=item.blob_hash,
        size_bytes=item.size_bytes,
        source_name=item.source_name,
        source_path=item.source_path,
        video_id=item.video_id,
        frame_index=item.frame_index,
        timestamp_seconds=item.timestamp_seconds,
        predict_only=item.predict_only,
    )
