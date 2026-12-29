"""Workspace services the server runs during its lifespan: database, writer, activity runner, orchestrator.

The orchestrator hears the end of each activity through ``OrchestratingEventSink`` (the runner's event
sink, wrapped here when the caller did not wrap it) and runs reconcile once the runner has started
(docs/design/13-slice1-contracts.md §4). Run and canvas changes committed through the database, and the
start and progress of block runs, are published as live events (``orchestration/live_events.py``, 13 §7.3).
The cached pipeline word of each project is kept on commit (``orchestration/project_states.py``); at start
the event log is pruned and a background thread fills the words and trash sizes an upgrade left unknown.
"""

import logging
import os
import threading
from collections.abc import Mapping, Sequence
from functools import partial
from pathlib import Path

from sqlalchemy import Engine
from sqlalchemy.orm import Session, sessionmaker

import vision_workflow_builder
from vision_workflow_builder.activities.kinds import (
    DATA_IMPORT_KIND,
    WORKFLOW_RUN_KIND,
    WORKFLOW_TEST_KIND,
    KindRegistry,
)
from vision_workflow_builder.activities.runner import ActivityRunner, EventSink, RunnerOptions
from vision_workflow_builder.activities.scheduler import Scheduler
from vision_workflow_builder.activities.sql_store import SqlActivityStore, SqlEventLog, prune_events
from vision_workflow_builder.blocks._registry import block_services
from vision_workflow_builder.core.config import Settings
from vision_workflow_builder.core.devices import get_devices
from vision_workflow_builder.orchestration.event_sink import OrchestratingEventSink
from vision_workflow_builder.orchestration.live_events import RunEventRecorder
from vision_workflow_builder.orchestration.orchestrator import Orchestrator
from vision_workflow_builder.orchestration.project_states import ProjectStateCache, fill_unknown_words
from vision_workflow_builder.pipeline.launch import BlockService
from vision_workflow_builder.projects.trash import TrashPlaces, fill_missing_trash_bytes, finish_marked_purges
from vision_workflow_builder.storage import migrate
from vision_workflow_builder.storage.base import utc_now
from vision_workflow_builder.storage.blobs import BlobStore
from vision_workflow_builder.storage.engine import create_session_factory, create_workspace_engine, sqlite_url
from vision_workflow_builder.storage.writer import WriterQueue
from vision_workflow_builder.tasks.import_apply import finalise_import
from vision_workflow_builder.tasks.import_rows import sweep_unfinished_imports
from vision_workflow_builder.tasks.workflow_runs import finalise_workflow_run
from vision_workflow_builder.web.database import WorkspaceDatabase

LOGGER = logging.getLogger(__name__)
DATABASE_FILE_NAME = "workspace.db"
ACTIVITIES_DIR_NAME = "activities"
BLOBS_DIR_NAME = "blobs"


def package_parent() -> Path:
    """Return the folder that contains the ``vision_workflow_builder`` package.

    Returns:
        The folder workers need on ``PYTHONPATH`` to import ``vision_workflow_builder.workers``.
    """
    return Path(vision_workflow_builder.__file__).resolve().parents[1]


def worker_environment(environ: dict[str, str] | None = None) -> dict[str, str]:
    """Build the extra environment of workers so they import the same code as the server.

    Args:
        environ: Current environment; ``None`` uses ``os.environ``.

    Returns:
        ``PYTHONPATH`` with the package folder first.
    """
    variables = dict(os.environ) if environ is None else environ
    existing = variables.get("PYTHONPATH")
    parts = [str(package_parent()), *([existing] if existing else [])]
    return {"PYTHONPATH": os.pathsep.join(parts)}


def fill_caches(database: WorkspaceDatabase, places: TrashPlaces, stop: threading.Event) -> None:
    """Fill the pipeline words and trash sizes an upgrade left unknown (runs on a background thread).

    Args:
        database: Workspace database.
        places: Where the projects keep files.
        stop: Set when the server stops.
    """
    try:
        words = fill_unknown_words(database, stop)
        sizes = 0 if stop.is_set() else fill_missing_trash_bytes(database, places)
    except Exception:
        LOGGER.warning("the project caches could not be filled yet", exc_info=True)
        return
    if words or sizes:
        LOGGER.info("filled %d pipeline words and %d trash sizes", words, sizes)


def detected_gpu_indices() -> tuple[int, ...]:
    """Return the indices of the CUDA GPUs found on this machine.

    Returns:
        GPU indices, empty without CUDA.
    """
    return tuple(gpu.index for gpu in get_devices().cuda_gpus)


class WorkspaceRuntime:
    """Opens the workspace database and runs the activity runner until stopped."""

    def __init__(
        self,
        settings: Settings,
        events: EventSink,
        *,
        kinds: KindRegistry | None = None,
        gpu_indices: Sequence[int] | None = None,
        options: RunnerOptions | None = None,
        block_services: Mapping[str, BlockService] | None = None,
    ) -> None:
        """Prepare the runtime; call ``start`` to open the database and run activities.

        Args:
            settings: Application settings (the workspace folder is used).
            events: Where live events are published; wrapped in an ``OrchestratingEventSink`` unless it
                is one already.
            kinds: Registered activity kinds; the built-in ones by default.
            gpu_indices: Available GPUs; detected when ``None``.
            options: Runner options; workers get ``PYTHONPATH`` set to the package folder by default.
            block_services: Block services by block type, used by the orchestrator to submit block runs;
                they replace the registered services (``blocks/_registry.py``) of the same type.
        """
        self.settings = settings
        self._events = (
            events if isinstance(events, OrchestratingEventSink) else OrchestratingEventSink(events)
        )
        self._block_services: Mapping[str, BlockService] = dict(block_services or {})
        self._kinds = kinds or KindRegistry()
        self._gpu_indices = gpu_indices
        self._options = options or RunnerOptions(worker_env=worker_environment())
        self._engine: Engine | None = None
        self._writer: WriterQueue | None = None
        self.writer: WriterQueue | None = None
        self.session_factory: sessionmaker[Session] | None = None
        self.store: SqlActivityStore | None = None
        self.blobs: BlobStore | None = None
        self.runner: ActivityRunner | None = None
        self.orchestrator: Orchestrator | None = None
        self.services: Mapping[str, BlockService] = {}
        self._recorder = RunEventRecorder(self._events)
        self._state_cache = ProjectStateCache()
        self._watched: sessionmaker[Session] | None = None
        self._fill_stop = threading.Event()
        self._filler: threading.Thread | None = None

    @property
    def events(self) -> OrchestratingEventSink:
        """Return the event sink the runner publishes to.

        Returns:
            The terminal-state hook around the caller's sink.
        """
        return self._events

    @property
    def database_path(self) -> Path:
        """Return the path of the workspace database.

        Returns:
            ``<workspace>/workspace.db``.
        """
        return self.settings.workspace_dir / DATABASE_FILE_NAME

    @property
    def activities_dir(self) -> Path:
        """Return the parent folder of the activity folders.

        Returns:
            ``<workspace>/activities``.
        """
        return self.settings.workspace_dir / ACTIVITIES_DIR_NAME

    def start(self) -> None:
        """Migrate and open the database, remove unfinished imports and marked purges, start, reconcile."""
        result = migrate.upgrade(sqlite_url(self.database_path))
        if result.from_revision != result.to_revision:
            LOGGER.info("database migrated from %s to %s", result.from_revision, result.to_revision)
        self._engine = create_workspace_engine(self.database_path)
        self.session_factory = create_session_factory(self._engine)
        self._recorder.install(self.session_factory)
        self._state_cache.install(self.session_factory)
        self._watched = self.session_factory
        self._writer = WriterQueue(self.session_factory)
        self._writer.start()
        self.writer = self._writer
        pruned = self._writer.submit(partial(prune_events, now=utc_now())).result()
        if pruned:
            LOGGER.info("pruned %d old event log entries", pruned)
        cleaned = self._writer.submit(sweep_unfinished_imports).result()
        if cleaned:
            LOGGER.warning("removed the partial rows of %d unfinished imports", cleaned)
        self.store = SqlActivityStore(self.session_factory, self._writer)
        gpus = detected_gpu_indices() if self._gpu_indices is None else tuple(self._gpu_indices)
        scheduler = Scheduler(self.store, gpu_indices=gpus)
        self.runner = ActivityRunner(
            scheduler,
            self._kinds,
            self._events,
            self.activities_dir,
            recorder=SqlEventLog(self._writer),
            options=self._options,
        )
        self.blobs = BlobStore(self.settings.workspace_dir / BLOBS_DIR_NAME)
        self.runner.register_finaliser(
            DATA_IMPORT_KIND, partial(finalise_import, self._writer, self.blobs, self.activities_dir)
        )
        for kind in (WORKFLOW_RUN_KIND, WORKFLOW_TEST_KIND):
            self.runner.register_finaliser(kind, partial(finalise_workflow_run, self.activities_dir))
        places = TrashPlaces(self.settings.workspace_dir, self.activities_dir, self.blobs)
        database = WorkspaceDatabase(self.session_factory, self._writer)
        finish_marked_purges(database, places)  # 13 §3
        self.services = {
            **block_services(self.session_factory, self.runner, self.blobs, self.activities_dir),
            **self._block_services,
        }
        self.orchestrator = Orchestrator(
            self.session_factory,
            self._writer,
            self.settings.workspace_dir,
            self.services,
            self.runner.cancel,
            self._events,
        )
        self._events.attach(self.orchestrator.notify)
        self._events.attach_updates(self.orchestrator.notify_update)
        self.orchestrator.start()
        recovered = self.runner.start()
        if recovered:
            LOGGER.warning("%d activities were interrupted by the last shutdown", len(recovered))
        self.orchestrator.reconcile()
        self._fill_stop.clear()
        self._filler = threading.Thread(
            target=fill_caches, args=(database, places, self._fill_stop), name="vwb-cache-fill", daemon=True
        )
        self._filler.start()

    def stop(self) -> None:
        """Stop the cache filler, the runner, the orchestrator (it settles what stopping cut), the writer."""
        self._fill_stop.set()
        if self._filler is not None:
            self._filler.join()
            self._filler = None
        if self.runner is not None:
            self.runner.stop()
            self.runner = None
        if self.orchestrator is not None:
            self.orchestrator.stop()
            self._events.attach(None)
            self._events.attach_updates(None)
            self.orchestrator = None
        self.services = {}
        self.blobs = None
        if self._writer is not None:
            self._writer.shutdown()
            self._writer = None
            self.writer = None
        if self._watched is not None:
            self._recorder.uninstall(self._watched)
            self._state_cache.uninstall(self._watched)
            self._watched = None
        if self._engine is not None:
            self._engine.dispose()
            self._engine = None
