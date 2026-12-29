"""Tests for vision_workflow_builder.tasks.task_bytes: the cached blob bytes of a task."""

import pytest
from sqlalchemy import update
from sqlalchemy.orm import Session
from tests.vision_workflow_builder.conftest import FakeClock

from vision_workflow_builder.projects.service import ProjectService
from vision_workflow_builder.storage.project_tables import Task
from vision_workflow_builder.tasks import task_bytes
from vision_workflow_builder.tasks.models import ItemKind, ItemSpec, SourceKind
from vision_workflow_builder.tasks.service import TaskService
from vision_workflow_builder.tasks.task_bytes import distinct_blob_sizes, refresh_task_bytes


def image(digest: str, size: int, name: str = "a.png") -> ItemSpec:
    """Build an image item.

    Args:
        digest: First character of its blob hash.
        size: Its size in bytes.
        name: Its file name.

    Returns:
        The item.
    """
    return ItemSpec(ItemKind.IMAGE, digest * 64, size, name)


def test_distinct_blob_sizes_keep_one_entry_per_blob() -> None:
    """Two items of one blob count once, at the largest size declared."""
    assert distinct_blob_sizes([image("a", 3), image("a", 5), image("b", 2)]) == {"a" * 64: 5, "b" * 64: 2}


def test_create_and_append_keep_the_task_bytes(
    session: Session, clock: FakeClock, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A new task counts its distinct blobs; appending adds only the blobs it does not hold yet."""
    monkeypatch.setattr(task_bytes, "HASH_CHUNK", 1)
    project = ProjectService(clock).create(session, "P").id
    service = TaskService(clock)
    created = service.create_task(session, project, "T", SourceKind.FOLDER, [image("a", 10), image("a", 10)])
    task = session.get_one(Task, created.task.id)
    assert task.blob_bytes == 10
    service.append_items(session, task.id, [image("a", 10, "b.png"), image("c", 4), image("d", 1)])
    assert task.blob_bytes == 15


def test_refresh_recomputes_from_the_items_and_ignores_a_missing_task(
    session: Session, clock: FakeClock
) -> None:
    """Items written with Core statements are counted by an explicit refresh."""
    project = ProjectService(clock).create(session, "P").id
    created = TaskService(clock).create_task(
        session, project, "T", SourceKind.FOLDER, [image("a", 7), image("b", 2)]
    )
    session.execute(update(Task).where(Task.id == created.task.id).values(blob_bytes=0))
    session.expire_all()
    assert refresh_task_bytes(session, created.task.id) == 9
    assert session.get_one(Task, created.task.id).blob_bytes == 9
    assert refresh_task_bytes(session, "missing") == 0
