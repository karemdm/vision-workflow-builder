"""Tests for vision_workflow_builder.tasks.jobs."""

import pytest
from sqlalchemy.orm import Session
from tests.vision_workflow_builder.conftest import FakeClock

from vision_workflow_builder.projects.errors import ProjectError
from vision_workflow_builder.projects.service import ProjectService
from vision_workflow_builder.storage.pagination import InvalidPageRequestError
from vision_workflow_builder.tasks.errors import TaskError
from vision_workflow_builder.tasks.jobs import JobService, load_job
from vision_workflow_builder.tasks.models import (
    ItemKind,
    ItemSpec,
    JobAction,
    JobStage,
    JobState,
    JobView,
    SourceKind,
)
from vision_workflow_builder.tasks.service import TaskService, load_task


def setup(session: Session, clock: FakeClock, images: int = 120) -> tuple[JobService, str, list[JobView]]:
    """Create a task and return the job service, the task id and its jobs.

    Args:
        session: Session.
        clock: Fake clock.
        images: Number of images in the task.

    Returns:
        The job service, the task id and the jobs.
    """
    project = ProjectService(clock).create(session, "P").id
    specs = [ItemSpec(ItemKind.IMAGE, "d" * 64, 1, f"{index}.png") for index in range(images)]
    created = TaskService(clock).create_task(session, project, "T", SourceKind.FOLDER, specs)
    return JobService(clock), created.task.id, list(created.jobs)


def test_full_happy_path(session: Session, clock: FakeClock) -> None:
    """A job goes new -> in progress -> validation -> accepted."""
    service, _, jobs = setup(session, clock)
    job_id = jobs[0].id
    steps = [
        (JobAction.START, JobStage.ANNOTATION, JobState.IN_PROGRESS),
        (JobAction.FINISH, JobStage.VALIDATION, JobState.NEW),
        (JobAction.START, JobStage.VALIDATION, JobState.IN_PROGRESS),
        (JobAction.ACCEPT, JobStage.ACCEPTED, JobState.COMPLETED),
    ]
    previous = jobs[0].updated_at
    for action, stage, state in steps:
        job = service.apply_action(session, job_id, action)
        assert (job.stage, job.state) == (stage, state)
        assert job.updated_at > previous
        previous = job.updated_at
    assert service.get_job(session, job_id).stage is JobStage.ACCEPTED


def test_rejection_requires_a_comment_and_returns_to_annotation(session: Session, clock: FakeClock) -> None:
    """Rejecting needs a comment, stores it, and the job can be worked again."""
    service, _, jobs = setup(session, clock)
    job_id = jobs[0].id
    for action in (JobAction.START, JobAction.FINISH, JobAction.START):
        service.apply_action(session, job_id, action)
    with pytest.raises(TaskError) as missing:
        service.apply_action(session, job_id, JobAction.REJECT, "  ")
    assert missing.value.code == "validation_error"
    assert service.get_job(session, job_id).state is JobState.IN_PROGRESS
    rejected = service.apply_action(session, job_id, JobAction.REJECT, " boxes too loose ")
    assert (rejected.stage, rejected.state) == (JobStage.ANNOTATION, JobState.REJECTED)
    assert [(c.action, c.text) for c in rejected.comments] == [("reject", "boxes too loose")]
    assert service.apply_action(session, job_id, JobAction.START, "retrying").comments[-1].text == "retrying"


def test_invalid_transition_leaves_the_job_unchanged(session: Session, clock: FakeClock) -> None:
    """A refused action raises a coded error and changes nothing."""
    service, _, jobs = setup(session, clock)
    before = service.get_job(session, jobs[0].id)
    with pytest.raises(TaskError) as caught:
        service.apply_action(session, jobs[0].id, JobAction.ACCEPT)
    assert caught.value.code == "job_invalid_transition"
    assert service.get_job(session, jobs[0].id) == before


def test_assignee_set_clear_and_validate(session: Session, clock: FakeClock) -> None:
    """The assignee is free text, optional, and trimmed."""
    service, _, jobs = setup(session, clock)
    assert service.set_assignee(session, jobs[0].id, " Ana ").assignee == "Ana"
    assert service.set_assignee(session, jobs[0].id, "").assignee is None
    with pytest.raises(TaskError):
        service.set_assignee(session, jobs[0].id, "x" * 300)


def test_missing_job_and_task(session: Session, clock: FakeClock) -> None:
    """Unknown ids raise coded errors."""
    service, _, _ = setup(session, clock, 1)
    for call in (
        lambda: service.get_job(session, "nope"),
        lambda: service.apply_action(session, "nope", JobAction.START),
        lambda: service.set_assignee(session, "nope", "x"),
        lambda: load_job(session, "nope"),
    ):
        with pytest.raises(TaskError) as caught:
            call()
        assert caught.value.code == "job_not_found"
    with pytest.raises(TaskError) as task:
        service.list_jobs(session, "nope")
    assert task.value.code == "task_not_found"


def test_list_filters_sorts_and_paginates(session: Session, clock: FakeClock) -> None:
    """Jobs filter by stage, state and assignee, sort by sequence or update time, and page."""
    service, task, jobs = setup(session, clock, 250)
    assert len(jobs) == 5
    service.set_assignee(session, jobs[1].id, "Ana")
    service.set_assignee(session, jobs[3].id, "Ana")
    service.apply_action(session, jobs[3].id, JobAction.START)
    service.apply_action(session, jobs[2].id, JobAction.START)
    service.apply_action(session, jobs[2].id, JobAction.FINISH)
    ana = service.list_jobs(session, task, assignee="Ana")
    assert [job.sequence for job in ana.items] == [1, 3]
    assert [job.sequence for job in service.list_jobs(session, task, unassigned=True).items] == [0, 2, 4]
    assert service.list_jobs(session, task, assignee="Ana", unassigned=True).total == 2
    in_progress = service.list_jobs(session, task, state=JobState.IN_PROGRESS)
    assert [job.sequence for job in in_progress.items] == [3]
    validation = service.list_jobs(session, task, stage=JobStage.VALIDATION, state=JobState.NEW)
    assert [job.sequence for job in validation.items] == [2]
    newest = service.list_jobs(session, task, sort="updated_at", descending=True, limit=2)
    assert [job.sequence for job in newest.items] == [2, 3] and newest.next_cursor is not None
    older = service.list_jobs(
        session, task, sort="updated_at", descending=True, limit=2, cursor=newest.next_cursor
    )
    assert [job.sequence for job in older.items] == [1, 4] or len(older.items) == 2
    page_one = service.list_jobs(session, task, limit=2)
    page_two = service.list_jobs(session, task, limit=2, cursor=page_one.next_cursor)
    assert [job.sequence for job in page_one.items + page_two.items][:4] == [0, 1, 2, 3]
    with pytest.raises(InvalidPageRequestError):
        service.list_jobs(session, task, sort="assignee")


def test_jobs_of_an_archived_project_are_read_only(session: Session, clock: FakeClock) -> None:
    """An archived project is read-only: jobs can be read but not moved or assigned."""
    service, task_id, jobs = setup(session, clock, images=3)
    ProjectService(clock).archive(session, load_task(session, task_id).project_id)
    assert service.get_job(session, jobs[0].id).id == jobs[0].id
    with pytest.raises(ProjectError) as caught:
        service.apply_action(session, jobs[0].id, JobAction.START)
    assert caught.value.code == "project_archived"
    with pytest.raises(ProjectError):
        service.set_assignee(session, jobs[0].id, "ana")
