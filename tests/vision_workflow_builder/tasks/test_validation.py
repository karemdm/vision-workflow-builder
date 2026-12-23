"""Tests for vision_workflow_builder.tasks.validation."""

import pytest

from vision_workflow_builder.tasks.errors import TaskError
from vision_workflow_builder.tasks.models import ItemKind, ItemSpec, VideoSpec
from vision_workflow_builder.tasks.validation import (
    check_new_task,
    clean_assignee,
    clean_comment,
)

HASH = "b" * 64


def image(**changes: object) -> ItemSpec:
    """Build a valid image spec with some fields replaced.

    Args:
        **changes: Fields to replace.

    Returns:
        The spec.
    """
    fields: dict[str, object] = {
        "kind": ItemKind.IMAGE,
        "blob_hash": HASH,
        "size_bytes": 1,
        "source_name": "a.png",
    }
    fields.update(changes)
    return ItemSpec(**fields)  # type: ignore[arg-type]


def frame(index: int | None = 0, key: str = "v", **changes: object) -> ItemSpec:
    """Build a valid frame spec with some fields replaced.

    Args:
        index: Frame index.
        key: Video key.
        **changes: Fields to replace.

    Returns:
        The spec.
    """
    return image(kind=ItemKind.FRAME, video_key=key, frame_index=index, **changes)


VIDEO = VideoSpec("v", HASH, 10, "v.mp4")


@pytest.mark.parametrize(
    ("items", "videos", "size", "field"),
    [
        ([], [], 50, "items"),
        ([image()], [], 0, "job_size"),
        ([image()], [], 1001, "job_size"),
        ([image(blob_hash="XYZ")], [], 50, "blob_hash"),
        ([image(size_bytes=-1)], [], 50, "size_bytes"),
        ([image(source_name=" ")], [], 50, "source_name"),
        ([image(video_key="v")], [], 50, "video_key"),
        ([frame()], [], 50, "video_key"),
        ([frame(None)], [VIDEO], 50, "frame_index"),
        ([frame(-1)], [VIDEO], 50, "frame_index"),
        ([frame(timestamp_seconds=-1.0)], [VIDEO], 50, "timestamp_seconds"),
        ([frame(0), frame(0)], [VIDEO], 50, "frame_index"),
        ([frame()], [VIDEO, VIDEO], 50, "videos"),
        ([frame()], [VideoSpec("v", "bad", 1, "v.mp4")], 50, "blob_hash"),
    ],
)
def test_invalid_tasks_are_refused(
    items: list[ItemSpec], videos: list[VideoSpec], size: int, field: str
) -> None:
    """Each kind of inconsistent input raises a validation error naming the field."""
    with pytest.raises(TaskError) as caught:
        check_new_task(items, videos, size)
    assert caught.value.code == "validation_error"
    assert caught.value.params == {"field": field}


def test_valid_task_passes() -> None:
    """Images and frames of a declared video are accepted."""
    check_new_task([image(), frame(0), frame(1)], [VIDEO], 50)


def test_assignee_and_comment_cleaning() -> None:
    """Blank values become None, long ones are refused, others are trimmed."""
    assert clean_assignee(None) is None and clean_assignee("  ") is None
    assert clean_assignee(" Ana ") == "Ana"
    assert clean_comment(None) is None and clean_comment("") is None
    assert clean_comment(" fix boxes ") == "fix boxes"
    with pytest.raises(TaskError):
        clean_assignee("x" * 201)
    with pytest.raises(TaskError):
        clean_comment("x" * 2001)
