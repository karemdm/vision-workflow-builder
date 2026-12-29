"""Tests for vision_workflow_builder.projects.trash."""

import logging
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from tests.vision_workflow_builder.conftest import FakeClock
from tests.vision_workflow_builder.storage.test_run_tables import block_run, insert

from vision_workflow_builder.core.model_heads import TASK_DETECTION
from vision_workflow_builder.orchestration.run_files import PURGE_MARKER, project_dir
from vision_workflow_builder.projects import trash as trash_module
from vision_workflow_builder.projects.errors import ProjectError
from vision_workflow_builder.projects.service import ProjectService
from vision_workflow_builder.projects.trash import (
    TrashPlaces,
    TrashService,
    TrashSummary,
    finish_marked_purges,
    free_name,
)
from vision_workflow_builder.storage.blobs import BlobStore
from vision_workflow_builder.storage.model_tables import ModelRecord
from vision_workflow_builder.storage.project_tables import Item, Project, ProjectState, Task
from vision_workflow_builder.storage.run_tables import BlockRun
from vision_workflow_builder.storage.tables import ActivityRecord, Event
from vision_workflow_builder.tasks.models import ItemKind, ItemSpec, SourceKind
from vision_workflow_builder.tasks.service import TaskService

RUN_FILE_BYTES = 7
ACTIVITY_FILE_BYTES = 11


class SessionDatabase:
    """Runs reads and writes on one test session, as ``WorkspaceDatabase`` does on the writer."""

    def __init__(self, session: Session) -> None:
        """Wrap the session.

        Args:
            session: Test session.
        """
        self.session = session
        self.fail_writes = False

    def read[T](self, function: Callable[[Session], T]) -> T:
        """Run a read.

        Args:
            function: Callable that receives the session.

        Returns:
            Its result.
        """
        return function(self.session)

    def write[T](self, function: Callable[[Session], T]) -> T:
        """Run a write and flush it, or fail as a crash before the write would.

        Args:
            function: Callable that receives the session.

        Returns:
            Its result.

        Raises:
            RuntimeError: While ``fail_writes`` is set.
        """
        if self.fail_writes:
            raise RuntimeError("the server stopped")
        result = function(self.session)
        self.session.flush()
        return result


@dataclass
class Workspace:
    """A workspace with two projects that share one blob and a model that shares another.

    Attributes:
        database: Database over the test session.
        places: Folders of the workspace.
        trash: The service.
        projects: Project service.
        first: Project with run files, an activity folder, an event and three items.
        second: Project holding the shared blob.
        own_blob: Blob only ``first`` uses.
        shared_blob: Blob both projects use.
        model_blob: Blob ``first`` uses that is also a model's file.
    """

    database: SessionDatabase
    places: TrashPlaces
    trash: TrashService
    projects: ProjectService
    first: str
    second: str
    own_blob: str
    shared_blob: str
    model_blob: str


def add_task(session: Session, project_id: str, blobs: list[tuple[str, int]]) -> None:
    """Create a task with one image per blob.

    Args:
        session: Session.
        project_id: Project.
        blobs: ``(hash, size)`` of each image.
    """
    specs = [
        ItemSpec(ItemKind.IMAGE, digest, size, f"img{index}.png")
        for index, (digest, size) in enumerate(blobs)
    ]
    TaskService().create_task(session, project_id, "batch", SourceKind.FOLDER, specs, job_size=2)


def add_activity(session: Session, project_id: str | None, activity_id: str, status: str = "done") -> None:
    """Insert an activity record.

    Args:
        session: Session.
        project_id: Its project, or ``None`` for a workspace activity.
        activity_id: Its id.
        status: Its status.
    """
    session.add(
        ActivityRecord(
            id=activity_id, kind="debug.sleep", project_id=project_id, queue="light", status=status
        )
    )
    session.flush()


@pytest.fixture
def workspace(session: Session, clock: FakeClock, tmp_path: Path) -> Workspace:
    """Build the workspace of the purge tests.

    Args:
        session: Test session.
        clock: Fake clock.
        tmp_path: Temporary folder.

    Returns:
        The workspace.
    """
    root = tmp_path / "ws"
    places = TrashPlaces(root, root / "activities", BlobStore(root / "blobs"))
    own, shared, model = (places.blobs.put(content) for content in (b"own", b"shared", b"model"))
    projects = ProjectService(clock)
    first = projects.create(session, "Street scenes").id
    second = projects.create(session, "Other").id
    add_task(session, first, [(own, 3), (shared, 6), (model, 5)])
    add_task(session, second, [(shared, 6)])
    session.add(
        ModelRecord(
            id="m1",
            name="detector",
            version=model,
            task=TASK_DETECTION,
            format="onnx",
            input_width=64,
            input_height=64,
            class_names=["car"],
            size_bytes=5,
        )
    )
    insert(
        session,
        block_run(first, clock, state="done"),
        block_run(first, clock, id="a1", kind="action", block_id=None, action="x", state="done"),
    )
    add_activity(session, first, "act1")
    session.add(Event(kind="activity.done", activity_id="act1", project_id=first, payload={}))
    session.flush()
    run_file = project_dir(root, first) / "runs" / "n1" / "b1" / "input" / "input.json"
    run_file.parent.mkdir(parents=True)
    run_file.write_bytes(b"x" * RUN_FILE_BYTES)
    activity_file = places.activities_dir / "act1" / "result.json"
    activity_file.parent.mkdir(parents=True)
    activity_file.write_bytes(b"y" * ACTIVITY_FILE_BYTES)
    return Workspace(
        SessionDatabase(session),
        places,
        TrashService(places, clock),
        projects,
        first,
        second,
        own,
        shared,
        model,
    )


def rows_of(session: Session, project_id: str) -> tuple[int, int, int, int]:
    """Count the rows a purge deletes.

    Args:
        session: Session.
        project_id: Project.

    Returns:
        Project, task, activity and event rows of the project.
    """
    counts = []
    for table, column in (
        (Project, Project.id),
        (Task, Task.project_id),
        (ActivityRecord, ActivityRecord.project_id),
        (Event, Event.project_id),
    ):
        counts.append(
            int(session.scalar(select(func.count()).select_from(table).where(column == project_id)) or 0)
        )
    return counts[0], counts[1], counts[2], counts[3]


def test_delete_impact_counts_what_goes_and_what_a_purge_frees(workspace: Workspace) -> None:
    """Shared and model blobs are not counted; the action row is not a run."""
    impact = workspace.database.read(lambda session: workspace.trash.delete_impact(session, workspace.first))
    assert (impact.tasks, impact.items, impact.runs, impact.active_activities) == (1, 3, 1, 0)
    assert impact.bytes == RUN_FILE_BYTES + ACTIVITY_FILE_BYTES + 3


@pytest.mark.parametrize("busy", ["activity", "block_run"])
def test_move_to_trash_is_refused_while_a_run_of_the_project_is_active(
    workspace: Workspace, session: Session, clock: FakeClock, busy: str
) -> None:
    """An active activity or block run blocks Move to trash; once it ends the move frees the name."""
    if busy == "activity":
        add_activity(session, workspace.first, "act2", status="running")
    else:
        insert(session, block_run(workspace.first, clock, id="b2", state="waiting_deps"))
    with pytest.raises(ProjectError) as caught:
        workspace.trash.move_to_trash(session, workspace.first)
    assert (caught.value.code, caught.value.params) == (
        "activity_running",
        {"project_id": workspace.first, "count": 1},
    )
    if busy == "activity":
        session.get_one(ActivityRecord, "act2").status = "cancelled"
    else:
        session.get_one(BlockRun, "b2").state = "cancelled"
    moved = workspace.trash.move_to_trash(session, workspace.first)
    assert workspace.trash.move_to_trash(session, workspace.first) == moved
    assert session.get_one(Project, workspace.first).deleted_at is not None
    assert workspace.projects.create(session, "street scenes").name == "street scenes"


def test_list_trash_shows_the_last_moved_first_with_sizes(workspace: Workspace, session: Session) -> None:
    """The trash lists only trashed projects, newest first, page by page."""
    workspace.trash.move_to_trash(session, workspace.second)
    workspace.trash.move_to_trash(session, workspace.first)
    first_page = workspace.trash.list_trash(session, limit=1)
    assert [(view.id, view.bytes) for view in first_page.items] == [
        (workspace.first, RUN_FILE_BYTES + ACTIVITY_FILE_BYTES + 3)
    ]
    second_page = workspace.trash.list_trash(session, limit=1, cursor=first_page.next_cursor)
    assert [view.id for view in second_page.items] == [workspace.second] and second_page.next_cursor is None


def test_move_to_trash_caches_the_measured_size_and_restore_clears_it(
    workspace: Workspace, session: Session
) -> None:
    """The size a read measured is cached at the move; the list and summary read it, restore forgets it."""
    measured = workspace.trash.measure(session, workspace.first)
    assert measured == RUN_FILE_BYTES + ACTIVITY_FILE_BYTES + 3
    workspace.trash.move_to_trash(session, workspace.first, freed_bytes=1000)
    workspace.trash.move_to_trash(session, workspace.second)
    assert session.get_one(ProjectState, workspace.first).trash_bytes == 1000
    assert {view.id: view.bytes for view in workspace.trash.list_trash(session).items} == {
        workspace.first: 1000,
        workspace.second: 0,
    }
    assert workspace.trash.summary(session) == TrashSummary(projects=2, bytes=1000)
    workspace.trash.restore(session, workspace.second)
    assert session.get_one(ProjectState, workspace.second).trash_bytes is None
    assert workspace.trash.summary(session) == TrashSummary(projects=1, bytes=1000)


def test_projects_trashed_before_the_cache_are_measured_on_the_spot_then_filled(
    workspace: Workspace, session: Session
) -> None:
    """Without a cached size the list and summary measure; the fill after start caches it once."""
    workspace.trash.move_to_trash(session, workspace.first)
    session.get_one(ProjectState, workspace.first).trash_bytes = None
    expected = RUN_FILE_BYTES + ACTIVITY_FILE_BYTES + 3
    assert [view.bytes for view in workspace.trash.list_trash(session).items] == [expected]
    assert workspace.trash.summary(session).bytes == expected
    assert trash_module.fill_missing_trash_bytes(workspace.database, workspace.places) == 1
    assert session.get_one(ProjectState, workspace.first).trash_bytes == expected
    assert trash_module.fill_missing_trash_bytes(workspace.database, workspace.places) == 0
    assert trash_module.store_trash_bytes(session, {workspace.second: 5, "gone": 5}) == 0


def test_restore_refuses_a_taken_name_with_a_free_suggestion(workspace: Workspace, session: Session) -> None:
    """A clash proposes the first free numbered name; restoring under it, or as given, works."""
    workspace.trash.move_to_trash(session, workspace.first)
    workspace.projects.create(session, "street scenes")
    workspace.projects.create(session, "Street scenes (2)")
    with pytest.raises(ProjectError) as caught:
        workspace.trash.restore(session, workspace.first)
    assert caught.value.code == "project_name_taken"
    assert caught.value.params == {"name": "Street scenes", "suggestion": "Street scenes (3)"}
    restored = workspace.trash.restore(session, workspace.first, "  Street scenes (3) ")
    assert (restored.name, session.get_one(Project, workspace.first).deleted_at) == (
        "Street scenes (3)",
        None,
    )
    assert workspace.trash.restore(session, workspace.first) == restored


def test_restore_of_an_archived_project_keeps_its_name_without_a_check(
    workspace: Workspace, session: Session
) -> None:
    """An archived project holds no name, so it comes back archived even when its name is taken."""
    workspace.projects.archive(session, workspace.first)
    workspace.trash.move_to_trash(session, workspace.first)
    workspace.projects.create(session, "Street scenes")
    restored = workspace.trash.restore(session, workspace.first)
    assert (restored.name, restored.archived) == ("Street scenes", True)


def test_restore_is_refused_once_a_purge_started(workspace: Workspace, session: Session) -> None:
    """A marked purge cannot be undone: the next start finishes it."""
    workspace.trash.move_to_trash(session, workspace.first)
    trash_module.mark_purge(workspace.places.workspace, workspace.first)
    with pytest.raises(ProjectError) as caught:
        workspace.trash.restore(session, workspace.first)
    assert caught.value.code == "project_purge_pending"


def test_free_name_fits_the_name_length() -> None:
    """A long name is cut so that the numbered suggestion stays within the limit."""
    assert free_name({"x" * 200}, "x" * 199 + "y") == "x" * 196 + " (2)"


def test_purge_interrupted_before_the_rows_is_finished_at_start(
    workspace: Workspace, session: Session
) -> None:
    """Order: marker, folders and own blobs, rows, marker last; a restart finishes a marked purge."""
    workspace.trash.move_to_trash(session, workspace.first)
    workspace.database.fail_writes = True
    with pytest.raises(RuntimeError):
        workspace.trash.delete_for_good(workspace.database, workspace.first)
    root = project_dir(workspace.places.workspace, workspace.first)
    assert [path.name for path in root.iterdir()] == [PURGE_MARKER]
    assert not (workspace.places.activities_dir / "act1").exists()
    blobs = workspace.places.blobs
    assert (blobs.exists(workspace.own_blob), blobs.exists(workspace.shared_blob)) == (False, True)
    assert rows_of(session, workspace.first) == (1, 1, 1, 1)
    workspace.database.fail_writes = False
    assert finish_marked_purges(workspace.database, workspace.places) == [workspace.first]
    assert rows_of(session, workspace.first) == (0, 0, 0, 0) and not root.exists()
    assert session.scalar(select(func.count()).select_from(Item)) == 1
    assert (blobs.exists(workspace.shared_blob), blobs.exists(workspace.model_blob)) == (True, True)
    assert rows_of(session, workspace.second)[:2] == (1, 1)


def test_purge_interrupted_after_the_rows_keeps_its_marker_until_it_finishes(
    workspace: Workspace, session: Session, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    """A held folder keeps the marker; finishing again later removes it."""
    workspace.trash.move_to_trash(session, workspace.first)

    def held(workspace_dir: Path, project_id: str) -> None:
        """Fail as a folder another program holds open.

        Args:
            workspace_dir: Workspace folder.
            project_id: Project.

        Raises:
            OSError: Always.
        """
        raise OSError("held")

    monkeypatch.setattr(trash_module, "finish_purge", held)
    with pytest.raises(OSError):
        workspace.trash.delete_for_good(workspace.database, workspace.first)
    with caplog.at_level(logging.WARNING):
        assert finish_marked_purges(workspace.database, workspace.places) == []
    assert "could not be finished" in caplog.text
    assert rows_of(session, workspace.first) == (0, 0, 0, 0)
    monkeypatch.undo()
    assert finish_marked_purges(workspace.database, workspace.places) == [workspace.first]
    assert not project_dir(workspace.places.workspace, workspace.first).exists()


def test_delete_for_good_refusals(workspace: Workspace, session: Session) -> None:
    """Only a project in the trash can be purged, and only while no activity of the workspace runs."""
    with pytest.raises(ProjectError) as caught:
        workspace.trash.delete_for_good(workspace.database, workspace.first)
    assert (caught.value.code, caught.value.params) == (
        "project_not_in_trash",
        {"project_id": workspace.first},
    )
    with pytest.raises(ProjectError) as missing:
        workspace.trash.delete_for_good(workspace.database, "nope")
    assert missing.value.code == "project_not_found"
    workspace.trash.move_to_trash(session, workspace.first)
    add_activity(session, None, "global", status="waiting")
    with pytest.raises(ProjectError) as busy:
        workspace.trash.delete_for_good(workspace.database, workspace.first)
    assert (busy.value.code, busy.value.params) == ("activity_running", {"count": 1})
    assert not (project_dir(workspace.places.workspace, workspace.first) / PURGE_MARKER).exists()


def test_empty_purges_every_trashed_project_and_keeps_the_others(
    workspace: Workspace, session: Session
) -> None:
    """Emptying deletes each trashed project for good; active projects stay; an empty trash is a no-op."""
    workspace.trash.move_to_trash(session, workspace.first)
    third = workspace.projects.create(session, "Third").id
    workspace.trash.move_to_trash(session, third)
    assert workspace.trash.empty(workspace.database) == 2
    assert rows_of(session, workspace.first)[0] + rows_of(session, third)[0] == 0
    assert rows_of(session, workspace.second)[0] == 1
    assert workspace.places.blobs.exists(workspace.shared_blob)
    assert workspace.trash.empty(workspace.database) == 0
