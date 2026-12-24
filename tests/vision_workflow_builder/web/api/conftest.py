"""Fixtures shared by the project and task endpoint tests."""

from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from tests.vision_workflow_builder.media.conftest import make_video

from vision_workflow_builder.core.config import Settings
from vision_workflow_builder.projects.service import ProjectService
from vision_workflow_builder.tasks.models import ItemKind, ItemSpec, SourceKind
from vision_workflow_builder.tasks.service import TaskService
from vision_workflow_builder.web.app import create_app

HASH = "d" * 64
__all__ = ["app", "client", "make_video", "seed_project", "seed_task"]


@pytest.fixture
def app(tmp_path: Path) -> FastAPI:
    """Create an app that opens a workspace database in a temporary folder.

    Args:
        tmp_path: Temporary folder.

    Returns:
        The app (its runtime starts with the client).
    """
    return create_app(Settings(workspace_dir=tmp_path), runtime=True)


@pytest.fixture
def client(app: FastAPI) -> Iterator[TestClient]:
    """Start the app and give a client for it.

    Args:
        app: The app.

    Yields:
        The test client.
    """
    with TestClient(app, base_url="http://localhost") as test_client:
        yield test_client


def seed_task(app: FastAPI, project_id: str, name: str = "batch", items: int = 5, job_size: int = 2) -> Any:
    """Create a task with images through the writer (import is not an endpoint yet).

    Args:
        app: Started app.
        project_id: Project of the task.
        name: Task name.
        items: Number of images.
        job_size: Maximum items per job.

    Returns:
        The ``NewTask`` result with the task and its jobs.
    """
    specs = [ItemSpec(ItemKind.IMAGE, HASH, 10, f"img{index}.png") for index in range(items)]
    writer = app.state.runtime.writer
    return writer.submit(
        lambda session: TaskService().create_task(
            session, project_id, name, SourceKind.FOLDER, specs, job_size=job_size
        )
    ).result()


def seed_project(app: FastAPI, name: str) -> str:
    """Create a project through the writer.

    Args:
        app: Started app.
        name: Project name.

    Returns:
        The project id.
    """
    view = app.state.runtime.writer.submit(lambda session: ProjectService().create(session, name)).result()
    return str(view.id)
