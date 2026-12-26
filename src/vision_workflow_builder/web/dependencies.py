"""FastAPI dependencies that read shared objects from the application state."""

from pathlib import Path

from fastapi import Request

from vision_workflow_builder.activities.runner import ActivityRunner
from vision_workflow_builder.activities.sql_store import SqlActivityStore
from vision_workflow_builder.core.config import Settings
from vision_workflow_builder.core.errors import AppError
from vision_workflow_builder.storage.blobs import BlobStore
from vision_workflow_builder.web.broker import EventBroker
from vision_workflow_builder.web.database import WorkspaceDatabase
from vision_workflow_builder.web.runtime import WorkspaceRuntime
from vision_workflow_builder.workflow.registry import BlockRegistry

SERVICE_UNAVAILABLE = "service_unavailable"


def get_settings(request: Request) -> Settings:
    """Return the settings the application was created with.

    Args:
        request: Current request.

    Returns:
        The settings.
    """
    settings: Settings = request.app.state.settings
    return settings


def get_block_registry(request: Request) -> BlockRegistry:
    """Return the registry of block types workflows may use.

    Args:
        request: Current request.

    Returns:
        The registry the application was created with.
    """
    registry: BlockRegistry = request.app.state.blocks
    return registry


def get_broker(request: Request) -> EventBroker:
    """Return the event broker of the application.

    Args:
        request: Current request.

    Returns:
        The broker.
    """
    broker: EventBroker = request.app.state.events
    return broker


def get_runtime(request: Request) -> WorkspaceRuntime:
    """Return the started workspace runtime.

    Args:
        request: Current request.

    Returns:
        The runtime.

    Raises:
        AppError: With ``service_unavailable`` when the app runs without activities.
    """
    runtime: WorkspaceRuntime | None = getattr(request.app.state, "runtime", None)
    if runtime is None or runtime.runner is None or runtime.store is None:
        raise AppError(SERVICE_UNAVAILABLE, {"service": "activities"}, "Activities are not running")
    return runtime


def get_activity_runner(request: Request) -> ActivityRunner:
    """Return the activity runner.

    Args:
        request: Current request.

    Returns:
        The runner.

    Raises:
        AppError: With ``service_unavailable`` when the app runs without activities.
    """
    runner = get_runtime(request).runner
    if runner is None:  # pragma: no cover - get_runtime checked it
        raise AppError(SERVICE_UNAVAILABLE)
    return runner


def get_activity_store(request: Request) -> SqlActivityStore:
    """Return the activity store.

    Args:
        request: Current request.

    Returns:
        The store.

    Raises:
        AppError: With ``service_unavailable`` when the app runs without activities.
    """
    store = get_runtime(request).store
    if store is None:  # pragma: no cover - get_runtime checked it
        raise AppError(SERVICE_UNAVAILABLE)
    return store


def get_database(request: Request) -> WorkspaceDatabase:
    """Return the accessor of the workspace database.

    Args:
        request: Current request.

    Returns:
        The accessor.

    Raises:
        AppError: With ``service_unavailable`` when the app runs without a workspace database.
    """
    runtime = get_runtime(request)
    if runtime.session_factory is None or runtime.writer is None:  # pragma: no cover - get_runtime checked it
        raise AppError(SERVICE_UNAVAILABLE, {"service": "database"}, "The database is not open")
    return WorkspaceDatabase(runtime.session_factory, runtime.writer)


def get_blob_store(request: Request) -> BlobStore:
    """Return the blob store of the workspace.

    Args:
        request: Current request.

    Returns:
        The blob store.

    Raises:
        AppError: With ``service_unavailable`` when the app runs without a workspace.
    """
    blobs = get_runtime(request).blobs
    if blobs is None:  # pragma: no cover - the runtime opens the store with the database
        raise AppError(SERVICE_UNAVAILABLE, {"service": "blobs"}, "The blob store is not open")
    return blobs


def get_activities_dir(request: Request) -> Path:
    """Return the parent folder of the activity folders (the stored results of runs).

    Args:
        request: Current request.

    Returns:
        ``<workspace>/activities``.

    Raises:
        AppError: With ``service_unavailable`` when the app runs without activities.
    """
    return get_runtime(request).activities_dir
