"""Tests for vision_workflow_builder.tasks.splitting."""

import pytest

from vision_workflow_builder.tasks.models import ItemKind, ItemSpec, JobRange
from vision_workflow_builder.tasks.splitting import order_items, segment_key, split_into_jobs


def counts(keys: list[str | None], size: int = 50) -> list[int]:
    """Split keys and return the job sizes.

    Args:
        keys: Segment keys.
        size: Job size.

    Returns:
        Items per job.
    """
    return [job.count for job in split_into_jobs(keys, size)]


@pytest.mark.parametrize(
    ("total", "expected"),
    [(0, []), (1, [1]), (49, [49]), (50, [50]), (51, [50, 1]), (100, [50, 50]), (120, [50, 50, 20])],
)
def test_images_fill_consecutive_jobs(total: int, expected: list[int]) -> None:
    """Images are cut in jobs of 50, only the last one can be shorter."""
    assert counts([None] * total) == expected


def test_ranges_are_contiguous_and_cover_everything() -> None:
    """Each job starts where the previous one ended."""
    jobs = split_into_jobs([None] * 120, 50)
    assert jobs == [JobRange(0, 50), JobRange(50, 50), JobRange(100, 20)]


def test_frames_of_one_video_fill_consecutive_jobs() -> None:
    """120 frames of a video make jobs 50, 50, 20."""
    assert counts(["v"] * 120) == [50, 50, 20]


def test_two_videos_never_share_a_job() -> None:
    """A new video starts a new job even if the previous one is not full."""
    assert counts(["a"] * 30 + ["b"] * 30) == [30, 30]
    assert counts(["a"] * 60 + ["b"] * 45) == [50, 10, 45]


def test_images_and_frames_never_share_a_job() -> None:
    """Images and frames are split apart."""
    assert counts([None] * 10 + ["v"] * 10) == [10, 10]


def test_custom_job_size_and_invalid_size() -> None:
    """The job size is editable; below 1 is a programming error."""
    assert counts([None] * 7, 3) == [3, 3, 1]
    with pytest.raises(ValueError, match="job_size"):
        split_into_jobs([None], 0)


def spec(kind: ItemKind, name: str, video: str | None = None, frame: int | None = None) -> ItemSpec:
    """Build an item spec.

    Args:
        kind: Item kind.
        name: Source name.
        video: Video key for frames.
        frame: Frame index for frames.

    Returns:
        The spec.
    """
    return ItemSpec(kind, "0" * 64, 1, name, video_key=video, frame_index=frame)


def test_order_groups_segments_and_sorts_frames() -> None:
    """Segments keep their first-appearance order; frames are sorted; images keep input order."""
    items = [
        spec(ItemKind.FRAME, "b2", "b", 2),
        spec(ItemKind.IMAGE, "i1"),
        spec(ItemKind.FRAME, "a1", "a", 1),
        spec(ItemKind.FRAME, "b0", "b", 0),
        spec(ItemKind.IMAGE, "i2"),
        spec(ItemKind.FRAME, "a0", "a", 0),
    ]
    assert [item.source_name for item in order_items(items)] == ["b0", "b2", "i1", "i2", "a0", "a1"]
    assert [segment_key(item) for item in order_items(items)] == ["b", "b", None, None, "a", "a"]
