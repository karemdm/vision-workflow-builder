"""Tests for vision_workflow_builder.tasks.import_rows: chunked writes, failed and stopped applies."""

import logging
from collections.abc import Callable
from concurrent.futures import Future
from functools import partial
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from tests.vision_workflow_builder.media.conftest import make_photos
from tests.vision_workflow_builder.tasks.conftest import Workspace, count, run_worker
from tests.vision_workflow_builder.workers.conftest import ACTIVITY_ID, run_import_worker

from vision_workflow_builder.orchestration.state import key_count
from vision_workflow_builder.pipeline.staleness import IMPORT_BLOCK
from vision_workflow_builder.projects.errors import ProjectError
from vision_workflow_builder.projects.listing import task_counts
from vision_workflow_builder.projects.service import ProjectService
from vision_workflow_builder.storage.base import utc_now
from vision_workflow_builder.storage.project_tables import Item, ItemGroup, Job, Project, Task, Video
from vision_workflow_builder.storage.run_tables import BlockRun
from vision_workflow_builder.storage.writer import WriterClosedError, WriterQueue
from vision_workflow_builder.tasks import import_rows
from vision_workflow_builder.tasks.errors import TaskError, TaskErrorCode
from vision_workflow_builder.tasks.import_apply import (
    AppliedImport,
    apply_in_session,
    finish_import,
    load_manifest,
)
from vision_workflow_builder.tasks.import_rows import (
    ImportPlan,
    ImportRequest,
    begin_import,
    complete_import,
    discard_import,
    insert_chunk,
    insert_members,
    pending_steps,
    prepare_import,
    sweep_unfinished_imports,
)
from vision_workflow_builder.tasks.service import TaskService

SECOND_ACTIVITY_ID = "b" * 32
THIRD_ACTIVITY_ID = "c" * 32
TABLES = (Task, Item, Job, Video, ItemGroup)


class ChunkTrap:
    """Stands in for ``insert_chunk`` and does something else when the chunk at ``start`` comes."""

    def __init__(self, start: int, action: Callable[[], None]) -> None:
        """Create the trap.

        Args:
            start: Start of the chunk that triggers ``action``.
            action: What to do instead of (or before) inserting that chunk; it may raise.
        """
        self.start = start
        self.action = action
        self.starts: list[int] = []

    def __call__(self, session: Session, plan: ImportPlan, start: int) -> int:
        """Insert a chunk, running the action first for the trapped one.

        Args:
            session: Write session.
            plan: The plan.
            start: Start of the chunk.

        Returns:
            The number of items inserted.
        """
        self.starts.append(start)
        if start == self.start:
            self.action()
        return insert_chunk(session, plan, start)


class RecordingSubmit:
    """Wraps ``WriterQueue.submit`` and keeps the future of every step."""

    def __init__(self, submit: Callable[[Callable[[Session], Any]], Future[Any]]) -> None:
        """Create the wrapper.

        Args:
            submit: The real ``submit``.
        """
        self.submit = submit
        self.futures: list[Future[Any]] = []

    def __call__(self, function: Callable[[Session], Any]) -> Future[Any]:
        """Submit a step and keep its future.

        Args:
            function: Write callable.

        Returns:
            Its future.
        """
        self.futures.append(self.submit(function))
        return self.futures[-1]


def archive_project(workspace: Workspace) -> None:
    """Archive the workspace's project from another connection.

    Args:
        workspace: Workspace under test.
    """
    with workspace.factory() as other:
        ProjectService().archive(other, workspace.project_id)
        other.commit()


def fail() -> None:
    """Raise like a failing disk would.

    Raises:
        OSError: Always.
    """
    raise OSError("disk I/O error")


@pytest.fixture
def small_chunks(monkeypatch: pytest.MonkeyPatch) -> None:
    """Write two items per chunk.

    Args:
        monkeypatch: Pytest helper.
    """
    monkeypatch.setattr(import_rows, "CHUNK_ROWS", 2)


def import_five(workspace: Workspace, tmp_path: Path, **options: Any) -> dict[str, Any]:
    """Run the worker on five distinct photos.

    Args:
        workspace: Workspace under test.
        tmp_path: Temporary folder.
        **options: Extra worker parameters.

    Returns:
        The result of the worker.
    """
    return run_worker(workspace, make_photos(tmp_path / "photos", [0, 8, 16, 24, 32]), **options)


def distinct_bytes(session: Session, task_id: str) -> int:
    """Add up the size of each distinct blob the items of a task use, the way the Storage screen counts.

    Args:
        session: Open session.
        task_id: The task.

    Returns:
        The bytes.
    """
    rows = session.execute(select(Item.blob_hash, Item.size_bytes).where(Item.task_id == task_id))
    sizes = {digest: size for digest, size in rows.tuples()}
    return sum(sizes.values())


def apply(workspace: Workspace, result: dict[str, Any], **options: Any) -> AppliedImport:
    """Apply the worker result of the workspace's activity.

    Args:
        workspace: Workspace under test.
        result: Result of the worker.
        **options: Extra ``finish_import`` arguments.

    Returns:
        The outcome.
    """
    return finish_import(
        workspace.writer,
        workspace.blobs,
        workspace.project_id,
        options.pop("activity_id", ACTIVITY_ID),
        workspace.activity_dir,
        result,
        **options,
    )


@pytest.mark.usefixtures("small_chunks")
def test_items_are_written_in_chunks_each_its_own_writer_step(
    workspace: Workspace, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Begin, three chunks of at most two items, complete: five commits, none holding every row."""
    result = import_five(workspace, tmp_path)
    recorder = RecordingSubmit(workspace.writer.submit)
    monkeypatch.setattr(workspace.writer, "submit", recorder)
    applied = apply(workspace, result)
    steps = recorder.futures
    assert len(steps) == 5 and [step.result() for step in steps[1:4]] == [2, 2, 1]
    assert applied.task.task.item_count == 5 and [job.item_count for job in applied.task.jobs] == [5]
    with workspace.factory() as session:
        assert session.scalars(select(Item.position).order_by(Item.position)).all() == list(range(5))
        task = session.get_one(Task, ACTIVITY_ID)
        assert task.blob_bytes == distinct_bytes(session, ACTIVITY_ID) > 0  # cached bytes match the chunks


@pytest.mark.usefixtures("small_chunks")
def test_a_failed_chunk_leaves_no_row_and_the_retry_completes(
    workspace: Workspace, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The rows of the chunks before the failure are removed; applying again creates the whole task."""
    result = import_five(workspace, tmp_path)
    monkeypatch.setattr(import_rows, "insert_chunk", ChunkTrap(2, fail))
    with pytest.raises(OSError, match="disk"):
        apply(workspace, result)
    assert [count(workspace, table) for table in TABLES] == [0] * len(TABLES)
    monkeypatch.setattr(import_rows, "insert_chunk", insert_chunk)
    assert apply(workspace, result).task.task.item_count == 5
    with workspace.factory() as session:  # the failed try never bumped the store revision
        assert session.get(Project, workspace.project_id).store_revision == 1  # type: ignore[union-attr]


@pytest.mark.usefixtures("small_chunks")
def test_a_failed_append_keeps_the_task_as_it_was(
    workspace: Workspace, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Items an append inserted before failing are removed; the task's items, jobs and count stay."""
    result = import_five(workspace, tmp_path)
    apply(workspace, result)
    monkeypatch.setattr(import_rows, "insert_chunk", ChunkTrap(4, fail))
    with pytest.raises(OSError):
        apply(workspace, result, activity_id=SECOND_ACTIVITY_ID, target_task_id=ACTIVITY_ID)
    with workspace.factory() as session:
        assert session.get(Task, ACTIVITY_ID).item_count == 5  # type: ignore[union-attr]
        assert session.scalars(select(Item.position).order_by(Item.position)).all() == list(range(5))
        assert session.scalar(select(func.count()).select_from(Job)) == 1
        assert session.get(ItemGroup, SECOND_ACTIVITY_ID) is None


@pytest.mark.usefixtures("small_chunks")
@pytest.mark.parametrize("sweep", [True, False])
def test_a_server_stop_mid_apply_leaves_rows_that_are_hidden_then_removed(
    workspace: Workspace,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
    sweep: bool,
) -> None:
    """The writer closes during the second chunk: the half-written task is hidden, then swept or redone.

    Either the start-up sweep removes it or the next apply of the same result starts it again cleanly.
    """
    result = import_five(workspace, tmp_path)
    trap = ChunkTrap(2, lambda: workspace.writer.shutdown(wait=False))
    monkeypatch.setattr(import_rows, "insert_chunk", trap)
    with caplog.at_level(logging.WARNING), pytest.raises(WriterClosedError):
        apply(workspace, result)
    assert "partial rows" in caplog.text and trap.starts == [0, 2]
    with workspace.factory() as session:
        assert session.get(Task, ACTIVITY_ID).item_count == 0  # type: ignore[union-attr]
        assert session.scalar(select(func.count()).select_from(Item)) == 4
        assert TaskService().list_tasks(session, workspace.project_id).items == []
    monkeypatch.setattr(import_rows, "insert_chunk", insert_chunk)
    restarted = WriterQueue(workspace.factory)
    restarted.start()
    try:
        if sweep:
            assert restarted.submit(sweep_unfinished_imports).result() == 1
            assert [count(workspace, table) for table in TABLES] == [0] * len(TABLES)
        workspace.writer = restarted
        assert apply(workspace, result).task.task.item_count == 5
    finally:
        restarted.shutdown()
    assert [count(workspace, table) for table in (Task, Item, Job)] == [1, 5, 1]


def begin_append(session: Session, project_id: str, manifest: dict[str, Any]) -> ImportPlan:
    """Begin an append of five items to the task of ``ACTIVITY_ID`` and insert them, without completing.

    Args:
        session: Write session.
        project_id: Project of the task.
        manifest: Decoded manifest.

    Returns:
        The plan of the unfinished append.
    """
    request = ImportRequest(project_id, SECOND_ACTIVITY_ID, manifest, range(5), ACTIVITY_ID)
    plan = begin_import(session, prepare_import(request))
    assert isinstance(plan, ImportPlan)
    insert_chunk(session, plan, 0)
    return plan


@pytest.mark.parametrize("cleaner", ["discard", "sweep", "retry"])
def test_an_unfinished_append_is_hidden_and_cleaned(session: Session, tmp_path: Path, cleaner: str) -> None:
    """Items past ``item_count`` and an unused video row are left out of the item list, then removed."""
    workspace_dir = tmp_path / "act"
    project_id = ProjectService().create(session, "P").id
    source = make_photos(tmp_path / "photos", [0, 8, 16, 24, 32])
    run_import_worker(workspace_dir, {"path": str(source), "name": "T"})
    manifest = load_manifest(workspace_dir / "import_manifest.json")
    apply_in_session(session, ImportRequest(project_id, ACTIVITY_ID, manifest, range(5)))
    plan = begin_append(session, project_id, manifest)
    now = utc_now()
    session.add(
        Video(
            id="v1",
            task_id=ACTIVITY_ID,
            blob_hash="0" * 64,
            size_bytes=1,
            source_name="v",
            created_at=now,
            updated_at=now,
        )
    )
    session.flush()
    assert TaskService().list_items(session, ACTIVITY_ID).total == 5
    assert session.scalar(select(func.count()).select_from(Item)) == 10
    if cleaner == "discard":
        discard_import(session, plan)
    elif cleaner == "sweep":
        assert sweep_unfinished_imports(session) == 1
    else:
        again = begin_import(session, prepare_import(plan.request))
        assert isinstance(again, ImportPlan) and again.first_position == 5
    assert session.scalar(select(func.count()).select_from(Item)) == 5
    assert session.scalars(select(Item.position).order_by(Item.position)).all()[:5] == list(range(5))
    assert session.get(Video, "v1") is None and session.get(Task, ACTIVITY_ID).item_count == 5  # type: ignore[union-attr]
    assert sweep_unfinished_imports(session) == 0


def test_discard_leaves_a_completed_or_vanished_import_alone(session: Session, tmp_path: Path) -> None:
    """A completed task keeps its rows, a deleted one is left as is, an unfinished one is no target."""
    project_id = ProjectService().create(session, "P").id
    source = make_photos(tmp_path / "photos", [0, 8])
    run_import_worker(tmp_path / "act", {"path": str(source), "name": "T"})
    manifest = load_manifest(tmp_path / "act" / "import_manifest.json")
    request = ImportRequest(project_id, ACTIVITY_ID, manifest, [0, 1])
    plan = begin_import(session, prepare_import(request))
    assert isinstance(plan, ImportPlan)
    with pytest.raises(TaskError) as unfinished:
        begin_import(
            session,
            prepare_import(ImportRequest(project_id, SECOND_ACTIVITY_ID, manifest, [0, 1], ACTIVITY_ID)),
        )
    assert unfinished.value.code == TaskErrorCode.TASK_NOT_FOUND
    insert_chunk(session, plan, 0)
    complete_import(session, plan)
    discard_import(session, plan)
    assert session.scalar(select(func.count()).select_from(Item)) == 2
    session.delete(session.get(Task, ACTIVITY_ID))
    session.flush()
    discard_import(session, plan)
    with pytest.raises(TaskError) as vanished:
        complete_import(session, plan)
    assert vanished.value.code == TaskErrorCode.TASK_NOT_FOUND


def test_a_project_archived_during_the_apply_fails_it_cleanly(
    workspace: Workspace, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The last step checks the project again; the chunks already written are removed."""
    result = import_five(workspace, tmp_path)
    monkeypatch.setattr(import_rows, "insert_chunk", ChunkTrap(0, partial(archive_project, workspace)))
    with pytest.raises(ProjectError):
        apply(workspace, result)
    assert [count(workspace, table) for table in TABLES] == [0] * len(TABLES)


class MemberTrap:
    """Stands in for ``insert_members`` and fails at the chunk that starts at ``start``."""

    def __init__(self, start: int) -> None:
        """Create the trap.

        Args:
            start: Start of the failing chunk.
        """
        self.start = start

    def __call__(self, session: Session, plan: ImportPlan, start: int) -> int:
        """Insert a chunk of members, or fail for the trapped one.

        Args:
            session: Write session.
            plan: The plan.
            start: Start of the chunk.

        Returns:
            The number of members inserted.
        """
        if start == self.start:
            fail()
        return insert_members(session, plan, start)


PAIRS = [0, 1, 24, 24, 40, 40]
"""Three pairs of near-duplicate photos: three groups, six members."""


@pytest.mark.usefixtures("small_chunks")
def test_groups_go_in_member_chunks_and_a_failure_removes_them(
    workspace: Workspace, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Each group row is inserted with its first member; when a later member chunk fails, no group is left."""
    result = run_worker(workspace, make_photos(tmp_path / "photos", PAIRS))
    monkeypatch.setattr(import_rows, "insert_members", MemberTrap(4))
    with pytest.raises(OSError):
        apply(workspace, result)
    assert [count(workspace, table) for table in TABLES] == [0] * len(TABLES)
    monkeypatch.setattr(import_rows, "insert_members", insert_members)
    apply(workspace, result)
    assert count(workspace, ItemGroup) == 3


def test_the_sweep_removes_the_groups_of_an_unfinished_import(session: Session, tmp_path: Path) -> None:
    """Every step but the last ran: the task, its items and its groups are removed."""
    project_id = ProjectService().create(session, "P").id
    run_import_worker(tmp_path / "act", {"path": str(make_photos(tmp_path / "photos", PAIRS)), "name": "T"})
    manifest = load_manifest(tmp_path / "act" / "import_manifest.json")
    plan = begin_import(session, prepare_import(ImportRequest(project_id, ACTIVITY_ID, manifest, range(6))))
    assert isinstance(plan, ImportPlan)
    assert [step(session) for step in pending_steps(plan)] == [6, 6]
    assert session.scalar(select(func.count()).select_from(ItemGroup)) == 3
    assert sweep_unfinished_imports(session) == 1
    for table in TABLES:
        assert session.scalar(select(func.count()).select_from(table)) == 0


def test_cached_counts_and_bytes_leave_out_an_unfinished_import(session: Session, tmp_path: Path) -> None:
    """A half-written new task and half-written append count nowhere until their last step commits.

    Home's task and item counts, the Import block's item count and the task's cached blob bytes keep the
    values of the completed rows; once both imports complete, every count includes them.
    """
    project_id = ProjectService().create(session, "P").id
    run_import_worker(
        tmp_path / "act", {"path": str(make_photos(tmp_path / "photos", [0, 8, 16])), "name": "T"}
    )
    manifest = load_manifest(tmp_path / "act" / "import_manifest.json")
    apply_in_session(session, ImportRequest(project_id, ACTIVITY_ID, manifest, range(3)))
    complete_bytes = session.get_one(Task, ACTIVITY_ID).blob_bytes
    plans = [
        begin_import(session, prepare_import(request))
        for request in (
            ImportRequest(project_id, SECOND_ACTIVITY_ID, manifest, range(3), ACTIVITY_ID),
            ImportRequest(project_id, THIRD_ACTIVITY_ID, manifest, range(3)),
        )
    ]
    for plan in plans:
        assert isinstance(plan, ImportPlan)
        insert_chunk(session, plan, 0)
    run = BlockRun(block_type=IMPORT_BLOCK, outputs={"task_ids": [ACTIVITY_ID, THIRD_ACTIVITY_ID]})
    assert task_counts(session, [project_id]) == ({project_id: 1}, {project_id: 3})
    assert key_count(session, run) == 3 and session.get_one(Task, ACTIVITY_ID).blob_bytes == complete_bytes
    for plan in plans:
        assert isinstance(plan, ImportPlan)
        complete_import(session, plan)
    assert task_counts(session, [project_id]) == ({project_id: 2}, {project_id: 9})
    assert key_count(session, run) == 9
    assert session.get_one(Task, THIRD_ACTIVITY_ID).blob_bytes == distinct_bytes(session, THIRD_ACTIVITY_ID)
