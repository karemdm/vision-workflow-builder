"""The cached size of a task's blobs (``tasks.blob_bytes``): one count per distinct blob of the task.

The Storage screens add these up per project instead of grouping every item of the project on each
request (scale audit 2026-12-29, issue 355). ``TaskService`` keeps the value when it creates a task or
appends items; code that writes items with Core statements calls ``refresh_task_bytes`` once it is done.

Decision: a project's item bytes are the sum of its tasks, so a blob that two tasks of the same project
share counts once per task (it was counted once per project before).
"""

from collections.abc import Iterable, Mapping

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from vision_workflow_builder.storage.project_tables import Item, Task
from vision_workflow_builder.tasks.models import ItemSpec

HASH_CHUNK = 500
"""Hashes per ``IN`` query, well under SQLite's limit of bound parameters."""


def distinct_blob_sizes(items: Iterable[ItemSpec]) -> dict[str, int]:
    """Give the size of each distinct blob of some items.

    Args:
        items: Items to add.

    Returns:
        Blob hash to its largest declared size.
    """
    sizes: dict[str, int] = {}
    for spec in items:
        sizes[spec.blob_hash] = max(sizes.get(spec.blob_hash, 0), spec.size_bytes)
    return sizes


def added_blob_bytes(session: Session, task_id: str, sizes: Mapping[str, int]) -> int:
    """Measure what new items add to a task's blob bytes; call it before inserting them.

    Args:
        session: Write session.
        task_id: The task.
        sizes: Distinct blob sizes of the new items (``distinct_blob_sizes``).

    Returns:
        The sizes of the blobs the task does not use yet.
    """
    hashes = sorted(sizes)
    present: set[str] = set()
    for start in range(0, len(hashes), HASH_CHUNK):
        part = hashes[start : start + HASH_CHUNK]
        present.update(
            session.scalars(select(Item.blob_hash).where(Item.task_id == task_id, Item.blob_hash.in_(part)))
        )
    return sum(size for digest, size in sizes.items() if digest not in present)


def refresh_task_bytes(session: Session, task_id: str) -> int:
    """Recompute a task's blob bytes from its items (for items written with Core statements).

    Args:
        session: Write session.
        task_id: The task; a missing task is ignored.

    Returns:
        The new value (0 for a missing task).
    """
    task = session.get(Task, task_id)
    if task is None:
        return 0
    blobs = (
        select(func.max(Item.size_bytes).label("size"))
        .where(Item.task_id == task_id)
        .group_by(Item.blob_hash)
        .subquery()
    )
    task.blob_bytes = int(session.scalar(select(func.coalesce(func.sum(blobs.c.size), 0))) or 0)
    return task.blob_bytes
