"""Tests for vision_workflow_builder.web.runtime."""

import os
import shutil
import subprocess
import sys
import threading
import time
from collections.abc import Callable, Mapping
from datetime import UTC, datetime
from pathlib import Path

import pytest
from tests.vision_workflow_builder.conftest import FakeClock
from tests.vision_workflow_builder.media.conftest import make_photos
from tests.vision_workflow_builder.storage.test_project_tables import add_project
from tests.vision_workflow_builder.storage.test_run_tables import block_run, insert

from vision_workflow_builder.activities.models import ActivityStatus
from vision_workflow_builder.activities.queues import ActivityNeeds
from vision_workflow_builder.activities.runner import RunnerOptions
from vision_workflow_builder.activities.scheduler import Scheduler
from vision_workflow_builder.activities.sql_store import SqlActivityStore
from vision_workflow_builder.core.config import Settings
from vision_workflow_builder.orchestration.event_sink import OrchestratingEventSink
from vision_workflow_builder.orchestration.run_files import mark_purge, project_dir, write_run_input
from vision_workflow_builder.pipeline.run_states import INTERRUPTED
from vision_workflow_builder.storage import migrate
from vision_workflow_builder.storage.engine import create_session_factory, create_workspace_engine, sqlite_url
from vision_workflow_builder.storage.project_tables import Project, ProjectState, Task
from vision_workflow_builder.storage.run_tables import BlockRun
from vision_workflow_builder.storage.tables import Event
from vision_workflow_builder.storage.writer import WriterQueue
from vision_workflow_builder.web import runtime as runtime_module
from vision_workflow_builder.web.broker import EventBroker
from vision_workflow_builder.web.runtime import (
    ACTIVITIES_DIR_NAME,
    DATABASE_FILE_NAME,
    WorkspaceRuntime,
    detected_gpu_indices,
    fill_caches,
    package_parent,
    worker_environment,
)


def test_package_parent_contains_the_package() -> None:
    """Workers find the package under the folder put on their path."""
    assert (package_parent() / "vision_workflow_builder" / "workers" / "emit.py").exists()


def test_worker_environment_prepends_the_package_folder() -> None:
    """The package folder comes first; an existing path is kept after it."""
    assert worker_environment({}) == {"PYTHONPATH": str(package_parent())}
    combined = worker_environment({"PYTHONPATH": "elsewhere"})["PYTHONPATH"]
    assert combined.split(os.pathsep) == [str(package_parent()), "elsewhere"]
    assert worker_environment()["PYTHONPATH"].startswith(str(package_parent()))


def without_coverage(environ: Mapping[str, str]) -> dict[str, str]:
    """Copy an environment without the variables that start pytest-cov in subprocesses.

    Args:
        environ: Environment to copy.

    Returns:
        The copy.
    """
    return {name: value for name, value in environ.items() if not name.startswith("COV_CORE_")}


def test_workers_import_the_installed_copy_of_the_package(tmp_path: Path) -> None:
    """In a non-editable install the workers get the folder of the installed package, not the source tree."""
    installed = tmp_path / "site-packages"
    source = Path(runtime_module.__file__).resolve().parents[1]
    shutil.copytree(
        source, installed / "vision_workflow_builder", ignore=shutil.ignore_patterns("__pycache__")
    )
    code = (
        "import os, subprocess, sys\n"
        "from vision_workflow_builder.web.runtime import worker_environment\n"
        "probe = 'import vision_workflow_builder.workers.debug_sleep as m; print(m.__file__)'\n"
        "env = {**os.environ, **worker_environment({})}\n"
        "child = subprocess.run([sys.executable, '-c', probe], env=env, cwd=sys.argv[1],\n"
        "                       capture_output=True, text=True, check=True)\n"
        "print(child.stdout.strip())\n"
    )
    elsewhere = tmp_path / "elsewhere"
    elsewhere.mkdir()
    server = subprocess.run(
        [sys.executable, "-c", code, str(elsewhere)],
        env={**without_coverage(os.environ), "PYTHONPATH": str(installed)},
        cwd=elsewhere,
        capture_output=True,
        text=True,
        check=True,
    )
    assert Path(server.stdout.strip()).resolve().is_relative_to(installed.resolve())


class FakeGpu:
    """A CUDA device as the device report lists it."""

    index = 3


class FakeReport:
    """A device report with one GPU."""

    cuda_gpus = (FakeGpu(),)


def test_detected_gpu_indices_reads_the_device_report(monkeypatch: pytest.MonkeyPatch) -> None:
    """GPU indices come from the cached device report.

    Args:
        monkeypatch: Pytest helper.
    """
    monkeypatch.setattr(runtime_module, "get_devices", lambda: FakeReport())
    assert detected_gpu_indices() == (3,)


def leave_running_activity(workspace: Path) -> str:
    """Simulate a crashed server: an activity stays ``running`` in the database.

    Args:
        workspace: Workspace folder.

    Returns:
        The activity identifier.
    """
    db_path = workspace / DATABASE_FILE_NAME
    migrate.upgrade(sqlite_url(db_path))
    engine = create_workspace_engine(db_path)
    writer = WriterQueue(create_session_factory(engine))
    writer.start()
    scheduler = Scheduler(SqlActivityStore(create_session_factory(engine), writer))
    activity = scheduler.submit("debug.sleep", ActivityNeeds.LIGHT)
    scheduler.start(activity.id)
    writer.shutdown()
    engine.dispose()
    return activity.id


def test_start_recovers_and_stop_closes_the_workspace(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Start migrates the database and interrupts left-over running activities; stop releases everything.

    Args:
        tmp_path: Temporary folder.
        monkeypatch: Pytest helper.
    """
    monkeypatch.setattr(runtime_module, "detected_gpu_indices", lambda: ())
    activity_id = leave_running_activity(tmp_path)
    broker = EventBroker()
    runtime = WorkspaceRuntime(Settings(workspace_dir=tmp_path), broker, options=RunnerOptions())
    assert runtime.database_path == tmp_path / DATABASE_FILE_NAME
    assert runtime.activities_dir == tmp_path / ACTIVITIES_DIR_NAME
    runtime.start()
    try:
        assert runtime.store is not None and runtime.runner is not None
        assert runtime.blobs is not None and (tmp_path / "blobs").is_dir()
        assert runtime.orchestrator is not None and runtime.events.inner is broker
        assert runtime.store.get(activity_id).status is ActivityStatus.INTERRUPTED
        events, _ = broker.events_after(0)
        assert [event.type for event in events] == ["activity.interrupted"]
    finally:
        runtime.stop()
    runtime.stop()
    assert runtime.runner is None and runtime.blobs is None and runtime.store is not None
    assert runtime.orchestrator is None


def test_start_settles_the_block_run_of_an_interrupted_activity(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, clock: FakeClock
) -> None:
    """The runner's recovery reaches the orchestrator: a block run left running ends failed ``interrupted``.

    Args:
        tmp_path: Temporary folder.
        monkeypatch: Pytest helper.
        clock: Fake clock.
    """
    monkeypatch.setattr(runtime_module, "detected_gpu_indices", lambda: ())
    activity_id = leave_running_activity(tmp_path)
    engine = create_workspace_engine(tmp_path / DATABASE_FILE_NAME)
    with create_session_factory(engine)() as session:
        project_id = add_project(session, clock).id
        insert(session, block_run(project_id, clock, state="running", activity_id=activity_id))
        session.commit()
    engine.dispose()
    sink = OrchestratingEventSink(EventBroker())
    runtime = WorkspaceRuntime(Settings(workspace_dir=tmp_path), sink, options=RunnerOptions())
    runtime.start()
    try:
        assert runtime.events is sink and runtime.orchestrator is not None
        runtime.orchestrator.flush().result(10)
        assert runtime.session_factory is not None
        with runtime.session_factory() as session:
            row = session.get_one(BlockRun, "b1")
            assert (row.state, (row.error or {}).get("code")) == ("failed", INTERRUPTED)
    finally:
        runtime.stop()


def test_start_runs_a_queued_import_through_the_registered_service(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, clock: FakeClock
) -> None:
    """Reconcile submits a queued Import run; the import creates the task, listed in ``task_ids``.

    Args:
        tmp_path: Temporary folder.
        monkeypatch: Pytest helper.
        clock: Fake clock.
    """
    monkeypatch.setattr(runtime_module, "detected_gpu_indices", lambda: ())
    photos = make_photos(tmp_path / "photos", [0, 16, 32])
    migrate.upgrade(sqlite_url(tmp_path / DATABASE_FILE_NAME))
    engine = create_workspace_engine(tmp_path / DATABASE_FILE_NAME)
    with create_session_factory(engine)() as session:
        row = block_run(add_project(session, clock).id, clock)
        insert(session, row)
        write_run_input(session, tmp_path, row, {"params": {"source_path": str(photos), "job_size": 2}})
        session.commit()
    engine.dispose()
    runtime = WorkspaceRuntime(Settings(workspace_dir=tmp_path), EventBroker())
    runtime.start()
    try:
        assert runtime.session_factory is not None
        deadline = time.monotonic() + 120.0
        while True:
            with runtime.session_factory() as session:
                run = session.get_one(BlockRun, "b1")
                if run.state not in ("queued", "running") or time.monotonic() > deadline:
                    break
            time.sleep(0.05)
        assert run.state == "done", run.error
        assert run.outputs == {"task_ids": [run.activity_id]}
        with runtime.session_factory() as session:
            task = session.get_one(Task, run.activity_id)
            assert (task.name, task.item_count) == ("photos", 3)
    finally:
        runtime.stop()


def test_start_finishes_a_marked_purge_before_the_runner_starts(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, clock: FakeClock
) -> None:
    """A purge a crash interrupted is finished at start: rows, run files and marker are gone.

    Args:
        tmp_path: Temporary folder.
        monkeypatch: Pytest helper.
        clock: Fake clock.
    """
    monkeypatch.setattr(runtime_module, "detected_gpu_indices", lambda: ())
    migrate.upgrade(sqlite_url(tmp_path / DATABASE_FILE_NAME))
    engine = create_workspace_engine(tmp_path / DATABASE_FILE_NAME)
    with create_session_factory(engine)() as session:
        project = add_project(session, clock)
        project.deleted_at = clock()
        project_id = project.id
        session.commit()
    engine.dispose()
    mark_purge(tmp_path, project_id)
    runtime = WorkspaceRuntime(Settings(workspace_dir=tmp_path), EventBroker(), options=RunnerOptions())
    runtime.start()
    try:
        assert runtime.session_factory is not None
        with runtime.session_factory() as session:
            assert session.get(Project, project_id) is None
        assert not project_dir(tmp_path, project_id).exists()
    finally:
        runtime.stop()


def test_start_prunes_events_fills_unknown_caches_and_keeps_the_word_on_commit(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, clock: FakeClock
) -> None:
    """Old events go; words and trash sizes an upgrade left unknown are filled; writes keep the word.

    Args:
        tmp_path: Temporary folder.
        monkeypatch: Pytest helper.
        clock: Fake clock.
    """
    monkeypatch.setattr(runtime_module, "detected_gpu_indices", lambda: ())
    migrate.upgrade(sqlite_url(tmp_path / DATABASE_FILE_NAME))
    engine = create_workspace_engine(tmp_path / DATABASE_FILE_NAME)
    with create_session_factory(engine)() as session:
        live = add_project(session, clock, "Live").id
        trashed = add_project(session, clock, "Gone")
        trashed.deleted_at = clock()
        session.add(Event(kind="old", payload={}, created_at=datetime(2000, 1, 1, tzinfo=UTC)))
        session.commit()
        trashed_id = trashed.id
    engine.dispose()
    runtime = WorkspaceRuntime(Settings(workspace_dir=tmp_path), EventBroker(), options=RunnerOptions())
    runtime.start()
    try:
        assert runtime.session_factory is not None and runtime.writer is not None
        deadline = time.monotonic() + 60.0
        while True:
            with runtime.session_factory() as session:
                states = {row.project_id: row for row in session.query(ProjectState)}
            if trashed_id in states or time.monotonic() > deadline:
                break
            time.sleep(0.05)
        assert (states[live].pipeline_word, states[trashed_id].trash_bytes) == ("empty", 0)
        runtime.writer.submit(lambda session: session.add(block_run(live, clock, block_id="imp"))).result()
        with runtime.session_factory() as session:
            assert session.query(Event).filter(Event.kind == "old").count() == 0
            assert session.get_one(ProjectState, live).pipeline_word == "empty"  # no canvas: nothing runs
    finally:
        runtime.stop()


class FailingDatabase:
    """A database whose reads fail, as when the server stops under the filler."""

    def read[T](self, function: Callable[..., T]) -> T:
        """Fail.

        Args:
            function: Ignored.

        Raises:
            RuntimeError: Always.
        """
        raise RuntimeError("stopped")

    def write[T](self, function: Callable[..., T]) -> T:
        """Fail.

        Args:
            function: Ignored.

        Raises:
            RuntimeError: Always.
        """
        raise RuntimeError("stopped")


def test_fill_caches_logs_instead_of_raising(tmp_path: Path, caplog: pytest.LogCaptureFixture) -> None:
    """A failing fill is logged as a warning; the server keeps running and readers compute meanwhile."""
    places = runtime_module.TrashPlaces(tmp_path, tmp_path / "activities", runtime_module.BlobStore(tmp_path))
    fill_caches(FailingDatabase(), places, threading.Event())  # type: ignore[arg-type]
    assert "could not be filled" in caplog.text


def test_start_removes_the_task_of_an_import_a_crash_left_unfinished(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, clock: FakeClock
) -> None:
    """A task whose import never completed (``item_count`` 0) is gone after start; a completed one stays.

    Args:
        tmp_path: Temporary folder.
        monkeypatch: Pytest helper.
        clock: Fake clock.
    """
    monkeypatch.setattr(runtime_module, "detected_gpu_indices", lambda: ())
    migrate.upgrade(sqlite_url(tmp_path / DATABASE_FILE_NAME))
    engine = create_workspace_engine(tmp_path / DATABASE_FILE_NAME)
    with create_session_factory(engine)() as session:
        project_id = add_project(session, clock).id
        for task_id, items in (("unfinished", 0), ("complete", 3)):
            session.add(
                Task(
                    id=task_id,
                    project_id=project_id,
                    name=task_id,
                    source_kind="folder",
                    job_size=50,
                    item_count=items,
                    created_at=clock(),
                    updated_at=clock(),
                )
            )
        session.commit()
    engine.dispose()
    runtime = WorkspaceRuntime(Settings(workspace_dir=tmp_path), EventBroker(), options=RunnerOptions())
    runtime.start()
    try:
        assert runtime.session_factory is not None
        with runtime.session_factory() as session:
            assert session.get(Task, "unfinished") is None and session.get(Task, "complete") is not None
    finally:
        runtime.stop()
