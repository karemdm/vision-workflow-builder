"""Order the items of a task and split them into jobs."""

from collections.abc import Sequence

from vision_workflow_builder.tasks.models import ItemKind, ItemSpec, JobRange


def segment_key(spec: ItemSpec) -> str | None:
    """Return the segment an item belongs to: its video key for frames, ``None`` for images.

    Args:
        spec: Item to classify.

    Returns:
        The video key, or ``None`` for an image.
    """
    return spec.video_key if spec.kind is ItemKind.FRAME else None


def order_items(specs: Sequence[ItemSpec]) -> list[ItemSpec]:
    """Group items so every video's frames (in frame order) and the images are contiguous.

    Segments keep the order in which they first appear; images keep their input order.

    Args:
        specs: Items in input order.

    Returns:
        The same items, regrouped.
    """
    segments: dict[str | None, list[ItemSpec]] = {}
    for spec in specs:
        segments.setdefault(segment_key(spec), []).append(spec)
    ordered: list[ItemSpec] = []
    for key, members in segments.items():
        if key is None:
            ordered.extend(members)
        else:
            ordered.extend(sorted(members, key=lambda member: member.frame_index or 0))
    return ordered


def split_into_jobs(keys: Sequence[str | None], job_size: int) -> list[JobRange]:
    """Split ordered items into jobs of at most ``job_size`` items of one segment.

    A job never mixes images with frames, nor frames of two videos; each segment fills
    consecutive jobs and only its last job may be shorter.

    Args:
        keys: Segment key of every item, in order (see ``segment_key``).
        job_size: Maximum items per job; at least 1.

    Returns:
        The job ranges, in order; empty when there are no items.

    Raises:
        ValueError: If ``job_size`` is below 1.
    """
    if job_size < 1:
        raise ValueError("job_size must be at least 1")
    ranges: list[JobRange] = []
    start = 0
    for position in range(1, len(keys) + 1):
        ends_segment = position == len(keys) or keys[position] != keys[start]
        if ends_segment or position - start == job_size:
            ranges.append(JobRange(start, position - start))
            start = position
    return ranges
