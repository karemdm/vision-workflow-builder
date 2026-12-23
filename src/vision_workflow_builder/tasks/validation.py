"""Input checks for new tasks and job edits."""

import re
from collections.abc import Sequence

from vision_workflow_builder.tasks.errors import TaskError, TaskErrorCode
from vision_workflow_builder.tasks.models import (
    MAX_ASSIGNEE_LENGTH,
    MAX_COMMENT_LENGTH,
    MAX_JOB_SIZE,
    ItemKind,
    ItemSpec,
    VideoSpec,
)

BLOB_HASH = re.compile(r"[0-9a-f]{64}")


def invalid(detail: str, field: str) -> TaskError:
    """Build a validation error.

    Args:
        detail: What is wrong.
        field: Name of the offending field.

    Returns:
        The error, ready to raise.
    """
    return TaskError(TaskErrorCode.VALIDATION, detail, {"field": field})


def check_blob(blob_hash: str, size_bytes: int, source_name: str) -> None:
    """Check the stored-file fields shared by items and videos.

    Args:
        blob_hash: SHA-256 of the file in lowercase hexadecimal.
        size_bytes: File size.
        source_name: Original file name.

    Raises:
        TaskError: With ``VALIDATION`` when a field is not valid.
    """
    if not BLOB_HASH.fullmatch(blob_hash):
        raise invalid("blob_hash must be 64 lowercase hexadecimal characters", "blob_hash")
    if size_bytes < 0:
        raise invalid("size_bytes cannot be negative", "size_bytes")
    if not source_name.strip():
        raise invalid("source_name cannot be empty", "source_name")


def check_item(spec: ItemSpec, video_keys: set[str]) -> None:
    """Check one item of a new task.

    Args:
        spec: Item to check.
        video_keys: Keys of the videos declared in the same request.

    Raises:
        TaskError: With ``VALIDATION`` when the item is not consistent.
    """
    check_blob(spec.blob_hash, spec.size_bytes, spec.source_name)
    if spec.kind is ItemKind.IMAGE:
        if spec.video_key is not None or spec.frame_index is not None or spec.timestamp_seconds is not None:
            raise invalid("an image cannot have video fields", "video_key")
        return
    if spec.video_key not in video_keys:
        raise invalid(f"frame refers to an unknown video {spec.video_key!r}", "video_key")
    if spec.frame_index is None or spec.frame_index < 0:
        raise invalid("a frame needs a frame_index of 0 or more", "frame_index")
    if spec.timestamp_seconds is not None and spec.timestamp_seconds < 0:
        raise invalid("timestamp_seconds cannot be negative", "timestamp_seconds")


def check_new_task(items: Sequence[ItemSpec], videos: Sequence[VideoSpec], job_size: int) -> None:
    """Check the content of a new task.

    Args:
        items: Items of the task.
        videos: Source videos of the task.
        job_size: Wanted items per job.

    Raises:
        TaskError: With ``VALIDATION`` when there are no items, the job size is out of range,
            video keys repeat, or an item is not consistent.
    """
    if not 1 <= job_size <= MAX_JOB_SIZE:
        raise invalid(f"job_size must be between 1 and {MAX_JOB_SIZE}", "job_size")
    if not items:
        raise invalid("a task needs at least one item", "items")
    keys = {video.key for video in videos}
    if len(keys) != len(videos):
        raise invalid("video keys must be unique", "videos")
    for video in videos:
        check_blob(video.blob_hash, video.size_bytes, video.source_name)
    frames: set[tuple[str | None, int | None]] = set()
    for spec in items:
        check_item(spec, keys)
        if spec.kind is ItemKind.FRAME:
            frame = (spec.video_key, spec.frame_index)
            if frame in frames:
                raise invalid("a video frame appears twice", "frame_index")
            frames.add(frame)


def clean_assignee(value: str | None) -> str | None:
    """Normalise an assignee name.

    Args:
        value: Name typed by the user, or ``None``.

    Returns:
        The trimmed name, or ``None`` when empty.

    Raises:
        TaskError: With ``VALIDATION`` when the name is too long.
    """
    if value is None or not value.strip():
        return None
    name = value.strip()
    if len(name) > MAX_ASSIGNEE_LENGTH:
        raise invalid(f"the assignee is longer than {MAX_ASSIGNEE_LENGTH} characters", "assignee")
    return name


def clean_comment(value: str | None) -> str | None:
    """Normalise a job comment.

    Args:
        value: Comment typed by the user, or ``None``.

    Returns:
        The trimmed comment, or ``None`` when empty.

    Raises:
        TaskError: With ``VALIDATION`` when the comment is too long.
    """
    if value is None or not value.strip():
        return None
    text = value.strip()
    if len(text) > MAX_COMMENT_LENGTH:
        raise invalid(f"the comment is longer than {MAX_COMMENT_LENGTH} characters", "comment")
    return text
