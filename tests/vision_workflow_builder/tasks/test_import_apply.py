"""Tests for vision_workflow_builder.tasks.import_apply."""

import json
import os
import shutil
import time
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker
from tests.vision_workflow_builder.media.conftest import make_photos, write_image
from tests.vision_workflow_builder.workers.conftest import ACTIVITY_ID, result_of, run_import_worker

from vision_workflow_builder.activities.kinds import KindRegistry
from vision_workflow_builder.activities.models import ActivityStatus
from vision_workflow_builder.activities.runner import ActivityRunner, RunnerOptions
from vision_workflow_builder.activities.scheduler import Scheduler
from vision_workflow_builder.activities.settings import LauncherSettings
from vision_workflow_builder.activities.store import InMemoryActivityStore
from vision_workflow_builder.projects.errors import ProjectError
from vision_workflow_builder.projects.service import ProjectService
from vision_workflow_builder.storage.blobs import BlobStore
from vision_workflow_builder.storage.engine import (
    create_session_factory,
    create_workspace_engine,
    sqlite_url,
)
from vision_workflow_builder.storage.migrate import upgrade
from vision_workflow_builder.storage.project_tables import (
    Item,
    ItemGroup,
    ItemGroupMember,
    Job,
    Project,
    Task,
    Video,
)
from vision_workflow_builder.storage.writer import WriterQueue
from vision_workflow_builder.tasks import import_apply
from vision_workflow_builder.tasks.errors import TaskError, TaskErrorCode
from vision_workflow_builder.tasks.import_apply import (
    APPEND_MARKER_KIND,
    MANIFEST_VERSION,
    STAGING_NAME,
    TARGET_TASK_PARAM,
    AppliedImport,
    apply_append,
    apply_import,
    finalise_import,
    finish_import,
    load_manifest,
    store_blobs,
    store_file,
)
from vision_workflow_builder.tasks.importing import PREDICT_ONLY_PARAM, ImportSpec, submit_import
from vision_workflow_builder.tasks.models import ItemKind
from vision_workflow_builder.tasks.service import TaskService
from vision_workflow_builder.workers import import_data

REPO_ROOT = Path(__file__).resolve().parents[3]


@dataclass
class Workspace:
    """A migrated database with a running writer, a blob store and one project."""

    factory: sessionmaker[Session]
    writer: WriterQueue
    blobs: BlobStore
    project_id: str
    activity_dir: Path


@pytest.fixture
def workspace(tmp_path: Path) -> Iterator[Workspace]:
    """Create the workspace pieces the import needs.

    Args:
        tmp_path: Temporary folder.

    Yields:
        The workspace; the writer is stopped afterwards.
    """
    db_path = tmp_path / "db.sqlite"
    upgrade(sqlite_url(db_path))
    engine = create_workspace_engine(db_path)
    factory = create_session_factory(engine)
    with factory() as session:
        project_id = ProjectService().create(session, "P").id
        session.commit()
    writer = WriterQueue(factory)
    writer.start()
    yield Workspace(factory, writer, BlobStore(tmp_path / "blobs"), project_id, tmp_path / "act")
    writer.shutdown()
    engine.dispose()


def run_worker(workspace: Workspace, source: Path, **params: Any) -> dict[str, Any]:
    """Run the import worker for the workspace's activity folder.

    Args:
        workspace: Workspace under test.
        source: Folder or video to import.
        **params: Extra worker parameters.

    Returns:
        The result payload of the worker.
    """
    code, messages = run_import_worker(workspace.activity_dir, {"path": str(source), "name": "T", **params})
    assert code == 0
    return result_of(messages)


def count(workspace: Workspace, table: type) -> int:
    """Count the rows of a table.

    Args:
        workspace: Workspace under test.
        table: Mapped class.

    Returns:
        The number of rows.
    """
    with workspace.factory() as session:
        return session.scalar(select(func.count()).select_from(table)) or 0


def test_folder_import_creates_task_items_jobs_and_groups(workspace: Workspace, tmp_path: Path) -> None:
    """101 images become one task with jobs of 50, 50 and 1; near-duplicates share a group."""
    source = make_photos(tmp_path / "photos", [0, 1] + [8 * (n % 5) + 8 for n in range(99)])
    (source / "broken.png").write_bytes(b"bad")
    result = run_worker(workspace, source)
    applied = finish_import(
        workspace.writer, workspace.blobs, workspace.project_id, ACTIVITY_ID, workspace.activity_dir, result
    )
    assert applied.created and applied.task.task.id == ACTIVITY_ID
    assert applied.task.task.item_count == 101 and applied.task.task.name == "T"
    assert [job.item_count for job in applied.task.jobs] == [50, 50, 1]
    assert [entry["reason"] for entry in applied.skipped] == ["corrupt"]
    with workspace.factory() as session:
        items = session.scalars(select(Item).order_by(Item.position)).all()
        assert [item.position for item in items] == list(range(101))
        assert all(item.kind == ItemKind.IMAGE and workspace.blobs.verify(item.blob_hash) for item in items)
        assert items[0].source_name == "img000.png" and items[0].source_path == str(source / "img000.png")
        groups = session.scalars(select(ItemGroup)).all()
        assert {group.kind for group in groups} == {"near_duplicate"}
        first = session.scalars(
            select(ItemGroupMember.item_id).where(ItemGroupMember.group_id == groups[0].id)
        ).all()
        assert {items[0].id, items[1].id} <= set(first)
        assert session.scalar(select(func.count()).select_from(Video)) == 0


def test_applying_the_same_result_twice_does_not_duplicate(workspace: Workspace, tmp_path: Path) -> None:
    """A retried result returns the existing task and adds no rows."""
    source = make_photos(tmp_path / "photos", [0, 1, 24, 40])
    result = run_worker(workspace, source)
    args = (workspace.writer, workspace.blobs, workspace.project_id, ACTIVITY_ID, workspace.activity_dir)
    first = finish_import(*args, result)
    before = [count(workspace, table) for table in (Task, Item, Job, ItemGroup, ItemGroupMember)]
    second = finish_import(*args, result)
    assert (first.created, second.created) == (True, False)
    assert second.task == first.task
    assert [count(workspace, table) for table in (Task, Item, Job, ItemGroup, ItemGroupMember)] == before
    with workspace.factory() as session:  # one bump for the import, none for the repeat
        assert session.get(Project, workspace.project_id).store_revision == 1  # type: ignore[union-attr]


def test_video_import_stores_the_video_frames_and_groups(
    workspace: Workspace, tmp_path: Path, make_video: Callable[..., Path]
) -> None:
    """60 frames give jobs of 50 and 10, a Video row, and one video group holding every frame."""
    video = make_video(frame_count=60, fps=10)
    result = run_worker(workspace, video, every_nth=1)
    applied = finish_import(
        workspace.writer, workspace.blobs, workspace.project_id, ACTIVITY_ID, workspace.activity_dir, result
    )
    assert [job.item_count for job in applied.task.jobs] == [50, 10]
    assert not (workspace.activity_dir / STAGING_NAME).exists()
    with workspace.factory() as session:
        row = session.scalars(select(Video)).one()
        assert workspace.blobs.verify(row.blob_hash) and row.source_name == "clip.mp4"
        assert (
            row.blob_hash
            == import_apply.load_manifest(workspace.activity_dir / "import_manifest.json")["video"]["sha256"]
        )
        items = session.scalars(select(Item).order_by(Item.position)).all()
        assert [item.frame_index for item in items] == list(range(60))
        assert {item.video_id for item in items} == {row.id}
        assert all(item.kind == ItemKind.FRAME and workspace.blobs.verify(item.blob_hash) for item in items)
        video_group = session.scalars(select(ItemGroup).where(ItemGroup.kind == "video")).one()
        assert video_group.parameters["video_id"] == row.id
        members = session.scalar(
            select(func.count())
            .select_from(ItemGroupMember)
            .where(ItemGroupMember.group_id == video_group.id)
        )
        assert members == 60


def test_duplicate_frames_are_grouped_apart_from_the_video_group(
    workspace: Workspace, make_video: Callable[..., Path]
) -> None:
    """A still video yields both a video group and a near-duplicate group of the same frames."""
    result = run_worker(workspace, make_video(frame_count=10, fps=10, still=True), every_nth=2)
    finish_import(
        workspace.writer, workspace.blobs, workspace.project_id, ACTIVITY_ID, workspace.activity_dir, result
    )
    with workspace.factory() as session:
        kinds = sorted(session.scalars(select(ItemGroup.kind)).all())
        assert kinds == ["near_duplicate", "video"]
        assert session.scalar(select(func.count()).select_from(ItemGroupMember)) == 10


def test_a_file_changed_after_hashing_is_skipped_and_groups_follow(
    workspace: Workspace, tmp_path: Path
) -> None:
    """A modified, a missing and a normal image: only the normal one stays, no group is left."""
    source = make_photos(tmp_path / "photos", [0, 1, 24, 40])
    result = run_worker(workspace, source)
    write_image(source / "img001.png", 30)  # near-duplicate partner changes
    (source / "img003.png").unlink()
    applied = finish_import(
        workspace.writer, workspace.blobs, workspace.project_id, ACTIVITY_ID, workspace.activity_dir, result
    )
    assert applied.task.task.item_count == 2
    reasons = {Path(entry["path"]).name: entry["reason"] for entry in applied.skipped}
    assert reasons == {"img001.png": "changed", "img003.png": "unreadable"}
    assert count(workspace, ItemGroup) == 0


def test_nothing_stored_is_an_error(workspace: Workspace, tmp_path: Path) -> None:
    """When every file vanished no task is created."""
    source = make_photos(tmp_path / "photos", [0])
    result = run_worker(workspace, source)
    (source / "img000.png").unlink()
    with pytest.raises(TaskError):
        finish_import(
            workspace.writer,
            workspace.blobs,
            workspace.project_id,
            ACTIVITY_ID,
            workspace.activity_dir,
            result,
        )
    assert count(workspace, Task) == 0


def test_archived_or_missing_project_is_refused(workspace: Workspace, tmp_path: Path) -> None:
    """The project rules of ``create_task`` apply to imports."""
    result = run_worker(workspace, make_photos(tmp_path / "photos", [0]))
    with pytest.raises(ProjectError):
        finish_import(
            workspace.writer, workspace.blobs, "missing", ACTIVITY_ID, workspace.activity_dir, result
        )
    assert count(workspace, Task) == 0


def test_same_activity_in_another_project_is_refused(session: Session, tmp_path: Path) -> None:
    """A task id already used by another project is never returned or overwritten."""
    first = ProjectService().create(session, "A").id
    second = ProjectService().create(session, "B").id
    source = make_photos(tmp_path / "photos", [0, 24])
    run_import_worker(tmp_path / "act", {"path": str(source), "name": "T"})
    manifest = load_manifest(tmp_path / "act" / "import_manifest.json")
    service = TaskService()
    created, was_new = apply_import(session, first, ACTIVITY_ID, manifest, [0, 1], service)
    assert was_new and created.task.project_id == first
    again, was_new = apply_import(session, first, ACTIVITY_ID, manifest, [0, 1], service)
    assert not was_new and again == created
    with pytest.raises(TaskError, match="another project"):
        apply_import(session, second, ACTIVITY_ID, manifest, [0, 1], service)


def write_manifest(folder: Path, **changes: Any) -> Path:
    """Write a minimal valid manifest, with fields replaced.

    Args:
        folder: Folder to write into.
        **changes: Fields to replace.

    Returns:
        The manifest path.
    """
    manifest = {
        "version": MANIFEST_VERSION,
        "source_kind": "folder",
        "name": "T",
        "job_size": 50,
        "near_duplicate_distance": 4,
        "video": None,
        "items": [],
        "groups": [],
        "skipped": [],
    } | changes
    path = folder / "m.json"
    path.write_text(json.dumps(manifest), encoding="utf-8")
    return path


@pytest.mark.parametrize(
    "changes",
    [
        {"version": 99},
        {"source_kind": "zip"},
        {"items": "x"},
        {"groups": None},
        {"video": {"path": "v"}},
        {"source_kind": "video"},
    ],
)
def test_unusable_manifests_are_refused(tmp_path: Path, changes: dict[str, Any]) -> None:
    """A manifest with the wrong version, kind or shape raises a validation error."""
    with pytest.raises(TaskError):
        load_manifest(write_manifest(tmp_path, **changes))


def test_missing_or_broken_manifest_is_refused(tmp_path: Path) -> None:
    """A missing file and invalid JSON both raise a validation error."""
    with pytest.raises(TaskError):
        load_manifest(tmp_path / "absent.json")
    (tmp_path / "bad.json").write_text("{", encoding="utf-8")
    with pytest.raises(TaskError):
        load_manifest(tmp_path / "bad.json")
    assert load_manifest(write_manifest(tmp_path))["name"] == "T"


def test_store_file_rejects_changed_content_without_leaving_a_blob(tmp_path: Path) -> None:
    """A file whose bytes differ from the expected digest is not kept."""
    blobs = BlobStore(tmp_path / "blobs")
    path = tmp_path / "f.bin"
    path.write_bytes(b"data")
    assert store_file(blobs, path, "0" * 64) is False
    assert [p for p in (tmp_path / "blobs").rglob("*") if p.is_file()] == []
    digest = blobs.put(b"data")
    assert store_file(blobs, tmp_path / "gone.bin", digest) is True  # already stored: file not read


def test_staged_file_outside_the_staging_folder_is_not_stored(tmp_path: Path) -> None:
    """A manifest cannot make the server store arbitrary files as staged frames."""
    blobs = BlobStore(tmp_path / "blobs")
    secret = tmp_path / "secret.txt"
    secret.write_bytes(b"secret")
    entry = {"path": str(secret), "staged": True, "sha256": "1" * 64}
    kept, problems = store_blobs(blobs, {"video": None, "items": [entry]}, tmp_path / "act")
    assert kept == [] and problems[0]["reason"] == "unsafe_path"


def test_unreadable_video_file_is_an_error(tmp_path: Path) -> None:
    """A video that vanished or changed before storing aborts the apply."""
    blobs = BlobStore(tmp_path / "blobs")
    video = {"path": str(tmp_path / "gone.mp4"), "sha256": "2" * 64}
    with pytest.raises(TaskError):
        store_blobs(blobs, {"video": video, "items": []}, tmp_path)
    changed = tmp_path / "v.mp4"
    changed.write_bytes(b"x")
    with pytest.raises(TaskError, match="changed"):
        store_blobs(blobs, {"video": {"path": str(changed), "sha256": "2" * 64}, "items": []}, tmp_path)


def test_manifest_versions_agree() -> None:
    """The worker and the server speak the same manifest version and staging folder."""
    assert import_data.MANIFEST_VERSION == MANIFEST_VERSION
    assert import_data.STAGING_NAME == STAGING_NAME


@pytest.fixture
def no_subprocess_coverage(monkeypatch: pytest.MonkeyPatch) -> None:
    """Keep pytest-cov out of real workers.

    Args:
        monkeypatch: Pytest helper to change the environment.
    """
    for name in list(os.environ):
        if name.startswith("COV_CORE_"):
            monkeypatch.delenv(name)


def test_finalise_import_builds_the_stored_result(workspace: Workspace, tmp_path: Path) -> None:
    """The finaliser applies the result, reports counts and skipped files, and marks prediction-only items."""
    source = make_photos(tmp_path / "photos", [0, 24, 40])
    (source / "notes.txt").write_text("x", encoding="utf-8")
    result = run_worker(workspace, source)
    activity = SimpleNamespace(
        id=workspace.activity_dir.name, project_id=workspace.project_id, params={PREDICT_ONLY_PARAM: True}
    )
    stored = finalise_import(
        workspace.writer, workspace.blobs, workspace.activity_dir.parent, activity, result
    )  # type: ignore[arg-type]
    assert stored == {
        "task_id": activity.id,
        "items": 3,
        "jobs": 1,
        "skipped": 1,
        "skipped_sample": [{"path": str(source / "notes.txt"), "reason": "unsupported"}],
    }
    with workspace.factory() as session:
        assert session.scalars(select(Item.predict_only)).all() == [True, True, True]
    orphan = SimpleNamespace(id=activity.id, project_id=None)
    with pytest.raises(TaskError):
        finalise_import(workspace.writer, workspace.blobs, tmp_path, orphan, result)  # type: ignore[arg-type]


SECOND_ACTIVITY_ID = "b" * 32


def import_into_existing(workspace: Workspace, tmp_path: Path) -> tuple[AppliedImport, AppliedImport]:
    """Import 101 images into a new task, then 101 more into that task.

    Args:
        workspace: Workspace under test.
        tmp_path: Temporary folder.

    Returns:
        The first import (new task) and the second one (added to it).
    """
    source = make_photos(tmp_path / "photos", [0, 1] + [8 * (n % 5) + 8 for n in range(99)])
    result = run_worker(workspace, source)
    args = (workspace.writer, workspace.blobs, workspace.project_id)
    first = finish_import(*args, ACTIVITY_ID, workspace.activity_dir, result)
    second = finish_import(
        *args, SECOND_ACTIVITY_ID, workspace.activity_dir, result, target_task_id=first.task.task.id
    )
    return first, second


def test_import_into_an_existing_task_adds_jobs_at_its_end(workspace: Workspace, tmp_path: Path) -> None:
    """The first jobs and positions stay; new items and jobs continue after them with the task's job size."""
    first, second = import_into_existing(workspace, tmp_path)
    assert second.created and second.task.task.id == first.task.task.id == ACTIVITY_ID
    assert [job.item_count for job in first.task.jobs] == [50, 50, 1]  # kept
    assert [job.item_count for job in second.task.jobs] == [50, 50, 1]
    assert [(job.sequence, job.start_position) for job in second.task.jobs] == [(3, 101), (4, 151), (5, 201)]
    assert second.task.task.item_count == 202 and count(workspace, Task) == 1
    with workspace.factory() as session:
        assert sorted(session.scalars(select(Item.position)).all()) == list(range(202))
        old = session.scalars(select(Job).order_by(Job.sequence).limit(3)).all()
        assert [(job.start_position, job.item_count) for job in old] == [(0, 50), (50, 50), (100, 1)]
        assert session.get(Project, workspace.project_id).store_revision == 2  # type: ignore[union-attr]
        groups = session.scalars(select(ItemGroup).where(ItemGroup.kind == "near_duplicate")).all()
        member_positions = [
            session.scalars(
                select(Item.position)
                .join(ItemGroupMember, ItemGroupMember.item_id == Item.id)
                .where(ItemGroupMember.group_id == group.id)
            ).all()
            for group in groups
        ]
        assert any(min(positions) >= 101 for positions in member_positions)  # groups of the new items


def test_applying_an_import_into_an_existing_task_twice_adds_once(
    workspace: Workspace, tmp_path: Path
) -> None:
    """A repeated result returns the jobs it added and changes nothing."""
    _, second = import_into_existing(workspace, tmp_path)
    before = [count(workspace, table) for table in (Item, Job, ItemGroup)]
    result = run_worker(workspace, tmp_path / "photos")
    again = finish_import(
        workspace.writer,
        workspace.blobs,
        workspace.project_id,
        SECOND_ACTIVITY_ID,
        workspace.activity_dir,
        result,
        target_task_id=ACTIVITY_ID,
    )
    assert not again.created and again.task.jobs == second.task.jobs
    assert [count(workspace, table) for table in (Item, Job, ItemGroup)] == before
    with workspace.factory() as session:
        assert session.get(ItemGroup, SECOND_ACTIVITY_ID).kind == APPEND_MARKER_KIND  # type: ignore[union-attr]


def test_an_import_into_a_task_of_another_project_or_a_marker_of_another_task_is_refused(
    session: Session, tmp_path: Path
) -> None:
    """A missing task, a task of another project and an activity id used for another task are refused."""
    first = ProjectService().create(session, "A").id
    second = ProjectService().create(session, "B").id
    source = make_photos(tmp_path / "photos", [0, 24])
    run_import_worker(tmp_path / "act", {"path": str(source), "name": "T"})
    manifest = load_manifest(tmp_path / "act" / "import_manifest.json")
    service = TaskService()
    apply_import(session, first, ACTIVITY_ID, manifest, [0, 1], service)
    for project, task_id in ((second, ACTIVITY_ID), (first, "missing")):
        with pytest.raises(TaskError) as refused:
            apply_append(session, project, SECOND_ACTIVITY_ID, task_id, manifest, [0, 1], service)
        assert refused.value.code == TaskErrorCode.TASK_NOT_FOUND
    apply_append(session, first, SECOND_ACTIVITY_ID, ACTIVITY_ID, manifest, [0, 1], service)
    other, _ = apply_import(session, first, "c" * 32, manifest, [0, 1], service)
    with pytest.raises(TaskError, match="another task"):
        apply_append(session, first, SECOND_ACTIVITY_ID, other.task.id, manifest, [0, 1], service)


def test_finalise_import_adds_to_the_task_the_activity_names(workspace: Workspace, tmp_path: Path) -> None:
    """The finaliser adds to the task the params name and marks only the added items for prediction only."""
    source = make_photos(tmp_path / "photos", [0, 24, 40])
    result = run_worker(workspace, source)
    first = SimpleNamespace(id=workspace.activity_dir.name, project_id=workspace.project_id, params={})
    bound = (workspace.writer, workspace.blobs, workspace.activity_dir.parent)
    finalise_import(*bound, first, result)  # type: ignore[arg-type]
    second = SimpleNamespace(
        id=first.id[:-1] + "b",
        project_id=workspace.project_id,
        params={TARGET_TASK_PARAM: first.id, PREDICT_ONLY_PARAM: True},
    )
    shutil.copytree(workspace.activity_dir, workspace.activity_dir.parent / second.id)
    stored = finalise_import(*bound, second, result)  # type: ignore[arg-type]
    assert (stored["task_id"], stored["items"], stored["jobs"]) == (first.id, 6, 1)
    with workspace.factory() as session:
        flags = session.scalars(select(Item.predict_only).order_by(Item.position)).all()
    assert flags == [False] * 3 + [True] * 3


@pytest.mark.usefixtures("no_subprocess_coverage")
def test_submit_run_and_finish_end_to_end(workspace: Workspace, tmp_path: Path) -> None:
    """Submit through the real runner, let the real worker process run, then apply its result."""
    source = make_photos(tmp_path / "photos", [0, 1, 24, 40])
    options = RunnerOptions(
        launcher_settings=LauncherSettings(heartbeat_timeout=60, cancel_grace=5, monitor_interval=0.05),
        worker_env={"PYTHONPATH": str(REPO_ROOT / "src")},
        wake_interval=0.05,
    )
    runner = ActivityRunner(
        Scheduler(InMemoryActivityStore()),
        KindRegistry(),
        _NullSink(),
        tmp_path / "activities",
        options=options,
    )
    runner.start()
    try:
        activity = submit_import(runner, workspace.project_id, ImportSpec(str(source), name="Real"))
        deadline = time.monotonic() + 60
        while runner.get(activity.id).status is not ActivityStatus.DONE and time.monotonic() < deadline:
            time.sleep(0.05)
        done = runner.get(activity.id)
    finally:
        runner.stop()
    assert done.status is ActivityStatus.DONE and done.result is not None
    applied = finish_import(
        workspace.writer,
        workspace.blobs,
        workspace.project_id,
        activity.id,
        tmp_path / "activities" / activity.id,
        done.result,
    )
    assert applied.task.task.name == "Real" and applied.task.task.item_count == 4
    assert applied.task.task.id == activity.id


class _NullSink:
    """Event sink that drops everything."""

    def publish(self, event_type: str, data: dict[str, Any], activity_id: str | None = None) -> None:
        """Ignore a live event.

        Args:
            event_type: Event type.
            data: Payload.
            activity_id: Activity.
        """

    def record(self, event_type: str, data: dict[str, Any], activity_id: str | None = None) -> None:
        """Ignore a recorded event.

        Args:
            event_type: Event type.
            data: Payload.
            activity_id: Activity.
        """
