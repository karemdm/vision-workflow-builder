"""Tests for vision_workflow_builder.tasks.service."""

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session
from tests.vision_workflow_builder.conftest import FakeClock

from vision_workflow_builder.projects.errors import ProjectError
from vision_workflow_builder.projects.service import ProjectService
from vision_workflow_builder.storage.project_tables import Item, Job, Video
from vision_workflow_builder.tasks.errors import TaskError, TaskErrorCode
from vision_workflow_builder.tasks.jobs import JobService
from vision_workflow_builder.tasks.models import (
    ItemKind,
    ItemSpec,
    JobStage,
    JobState,
    SourceKind,
    VideoSpec,
)
from vision_workflow_builder.tasks.service import TaskService, load_task

HASH = "c" * 64


def images(count: int) -> list[ItemSpec]:
    """Build image specs.

    Args:
        count: Number of images.

    Returns:
        The specs.
    """
    return [
        ItemSpec(ItemKind.IMAGE, HASH, 10, f"img{index}.png", f"/data/img{index}.png")
        for index in range(count)
    ]


def frames(key: str, count: int) -> list[ItemSpec]:
    """Build frame specs of one video, in reverse order to test sorting.

    Args:
        key: Video key.
        count: Number of frames.

    Returns:
        The specs.
    """
    return [
        ItemSpec(ItemKind.FRAME, HASH, 10, f"{key}-{index}.jpg", None, key, index, float(index))
        for index in reversed(range(count))
    ]


def setup(session: Session, clock: FakeClock) -> tuple[TaskService, str]:
    """Create the service and a project.

    Args:
        session: Session.
        clock: Fake clock.

    Returns:
        The service and the project id.
    """
    return TaskService(clock), ProjectService(clock).create(session, "P").id


@pytest.mark.parametrize(("total", "sizes"), [(1, [1]), (50, [50]), (51, [50, 1]), (120, [50, 50, 20])])
def test_create_task_splits_images(session: Session, clock: FakeClock, total: int, sizes: list[int]) -> None:
    """Jobs cover consecutive ranges of 50 items, all new in annotation."""
    service, project = setup(session, clock)
    created = service.create_task(session, project, " Batch ", SourceKind.FOLDER, images(total))
    assert created.task.name == "Batch" and created.task.item_count == total
    assert [job.item_count for job in created.jobs] == sizes
    assert [job.start_position for job in created.jobs] == [sum(sizes[:i]) for i in range(len(sizes))]
    assert [job.sequence for job in created.jobs] == list(range(len(sizes)))
    assert {(job.stage, job.state) for job in created.jobs} == {(JobStage.ANNOTATION, JobState.NEW)}


def test_two_videos_get_their_own_ordered_jobs(session: Session, clock: FakeClock) -> None:
    """Frames are ordered by index, linked to their video, and videos never share a job."""
    service, project = setup(session, clock)
    videos = [VideoSpec("a", HASH, 5, "a.mp4", 60.0), VideoSpec("b", HASH, 5, "b.mp4")]
    items = frames("a", 60) + frames("b", 20)
    created = service.create_task(session, project, "Vids", SourceKind.VIDEO, items, videos)
    assert [job.item_count for job in created.jobs] == [50, 10, 20]
    listed = service.list_items(session, created.task.id, limit=100)
    assert [item.frame_index for item in listed.items[:3]] == [0, 1, 2]
    assert len({item.video_id for item in listed.items}) == 2
    assert [item.position for item in listed.items] == list(range(80))
    assert session.scalars(select(Video.source_name).order_by(Video.source_name)).all() == ["a.mp4", "b.mp4"]
    last_job = service.list_items(session, created.task.id, job_id=created.jobs[2].id)
    assert {item.source_name[0] for item in last_job.items} == {"b"} and last_job.total == 20


def test_custom_job_size(session: Session, clock: FakeClock) -> None:
    """The job size is editable at creation."""
    service, project = setup(session, clock)
    created = service.create_task(session, project, "T", SourceKind.UPLOAD, images(7), job_size=3)
    assert [job.item_count for job in created.jobs] == [3, 3, 1]
    assert created.task.job_size == 3


def test_create_task_checks_project_name_and_items(session: Session, clock: FakeClock) -> None:
    """Missing or archived projects, blank names and empty tasks are refused."""
    service, project = setup(session, clock)
    with pytest.raises(ProjectError) as missing:
        service.create_task(session, "nope", "T", SourceKind.FOLDER, images(1))
    assert missing.value.code == "project_not_found"
    with pytest.raises(ProjectError) as blank:
        service.create_task(session, project, " ", SourceKind.FOLDER, images(1))
    assert blank.value.code == "validation_error"
    with pytest.raises(TaskError) as empty:
        service.create_task(session, project, "T", SourceKind.FOLDER, [])
    assert empty.value.code == "validation_error"
    ProjectService(clock).archive(session, project)
    with pytest.raises(ProjectError) as archived:
        service.create_task(session, project, "T", SourceKind.FOLDER, images(1))
    assert archived.value.code == "project_archived"


def test_get_and_list_tasks(session: Session, clock: FakeClock) -> None:
    """Tasks are read by id and listed per project with cursors and sort keys."""
    service, project = setup(session, clock)
    ids = [
        service.create_task(session, project, name, SourceKind.FOLDER, images(1)).task.id for name in "bca"
    ]
    assert service.get_task(session, ids[0]).name == "b"
    first = service.list_tasks(session, project, limit=2)
    assert [task.name for task in first.items] == ["b", "c"] and first.next_cursor is not None
    rest = service.list_tasks(session, project, limit=2, cursor=first.next_cursor)
    assert [task.name for task in rest.items] == ["a"]
    by_name = service.list_tasks(session, project, sort="name")
    assert [task.name for task in by_name.items] == ["a", "b", "c"]
    with pytest.raises(TaskError) as missing:
        service.get_task(session, "nope")
    assert missing.value.code == "task_not_found"
    with pytest.raises(ProjectError):
        service.list_tasks(session, "nope")
    with pytest.raises(TaskError):
        load_task(session, "nope")


def test_list_items_paginates_and_validates_job(session: Session, clock: FakeClock) -> None:
    """Items page in order, descending works, and a job of another task is refused."""
    service, project = setup(session, clock)
    one = service.create_task(session, project, "One", SourceKind.FOLDER, images(5))
    two = service.create_task(session, project, "Two", SourceKind.FOLDER, images(2))
    first = service.list_items(session, one.task.id, limit=3)
    rest = service.list_items(session, one.task.id, limit=3, cursor=first.next_cursor)
    assert [item.position for item in first.items + rest.items] == [0, 1, 2, 3, 4]
    backwards = service.list_items(session, one.task.id, descending=True, limit=2)
    assert [item.position for item in backwards.items] == [4, 3]
    with pytest.raises(TaskError) as wrong:
        service.list_items(session, one.task.id, job_id=two.jobs[0].id)
    assert wrong.value.code == "job_not_found"
    with pytest.raises(TaskError):
        service.list_items(session, "nope")


def test_job_service_is_independent_of_task_creation(session: Session, clock: FakeClock) -> None:
    """Jobs created with a task can be read through the job service."""
    service, project = setup(session, clock)
    created = service.create_task(session, project, "T", SourceKind.FOLDER, images(60))
    assert JobService(clock).get_job(session, created.jobs[1].id) == created.jobs[1]


def test_append_items_continues_positions_and_jobs_and_keeps_job_lengths(
    session: Session, clock: FakeClock
) -> None:
    """New items follow the last position, new jobs follow the last job; the old jobs do not change."""
    service, project = setup(session, clock)
    created = service.create_task(session, project, "Batch", SourceKind.FOLDER, images(120), job_size=40)
    before = [(job.id, job.sequence, job.start_position, job.item_count) for job in created.jobs]
    added = service.append_items(session, created.task.id, images(70))
    assert [job.item_count for job in added.jobs] == [40, 30]  # the task's own job size
    assert [job.sequence for job in added.jobs] == [3, 4]
    assert [job.start_position for job in added.jobs] == [120, 160]
    assert added.task.item_count == 190 and added.task.id == created.task.id
    rows = session.scalars(select(Job).where(Job.task_id == created.task.id).order_by(Job.sequence)).all()
    assert [(job.id, job.sequence, job.start_position, job.item_count) for job in rows[:3]] == before
    positions = session.scalars(select(Item.position).where(Item.task_id == created.task.id)).all()
    assert sorted(positions) == list(range(190))


def test_append_frames_after_images_in_jobs_of_their_own(session: Session, clock: FakeClock) -> None:
    """Frames added to a task of images get their video and ordered frames; no job mixes them with images."""
    service, project = setup(session, clock)
    created = service.create_task(session, project, "Batch", SourceKind.FOLDER, images(10))
    added = service.append_items(
        session, created.task.id, frames("a", 60), [VideoSpec("a", HASH, 5, "a.mp4", 60.0)]
    )
    assert [(job.start_position, job.item_count) for job in added.jobs] == [(10, 50), (60, 10)]
    listed = service.list_items(session, created.task.id, job_id=added.jobs[0].id)
    assert [item.frame_index for item in listed.items[:3]] == [0, 1, 2]
    assert len({item.video_id for item in listed.items}) == 1 and None not in {
        item.video_id for item in listed.items
    }


def test_append_to_a_missing_task_or_with_no_items_is_refused(session: Session, clock: FakeClock) -> None:
    """The task must exist and the items must be valid."""
    service, project = setup(session, clock)
    with pytest.raises(TaskError) as missing:
        service.append_items(session, "nope", images(1))
    assert missing.value.code == TaskErrorCode.TASK_NOT_FOUND
    created = service.create_task(session, project, "Batch", SourceKind.FOLDER, images(1))
    with pytest.raises(TaskError) as empty:
        service.append_items(session, created.task.id, [])
    assert empty.value.code == TaskErrorCode.VALIDATION
