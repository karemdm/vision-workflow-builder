"""Fixtures shared by the project and task endpoint tests."""

from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import select
from tests.vision_workflow_builder.media.conftest import make_video
from tests.vision_workflow_builder.tasks.conftest import region, write_run

from vision_workflow_builder.activities.kinds import DEBUG_SLEEP_KIND, WORKFLOW_RUN_KIND
from vision_workflow_builder.core.config import Settings
from vision_workflow_builder.projects.service import ProjectService
from vision_workflow_builder.storage.project_tables import Item
from vision_workflow_builder.tasks.models import ItemKind, ItemSpec, SourceKind
from vision_workflow_builder.tasks.service import TaskService
from vision_workflow_builder.web.app import create_app

HASH = "d" * 64
__all__ = ["StoredRun", "app", "client", "make_video", "seed_project", "seed_task", "stored_run"]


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


@dataclass(frozen=True)
class StoredRun:
    """A prediction that waits in the queue while its folder holds results.

    Attributes:
        activity_id: Id of the ``workflow.run`` activity.
        item_ids: Its six items in run order (see ``stored_run`` for what each one holds).
        sleeper_id: Id of the ``debug.sleep`` activity that keeps the run waiting.
    """

    activity_id: str
    item_ids: list[str]
    sleeper_id: str


@pytest.fixture
def stored_run(app: FastAPI, client: TestClient) -> StoredRun:
    """Queue a prediction behind a long sleeper and write the files a worker would have left.

    Items: 0 has car, car and bus, 1 has nothing, 2 failed, 3 has one bus, 4 and 5 are not run yet.

    Args:
        app: Started app.
        client: Test client (the app is started).

    Returns:
        The run, its items and the activity that holds it back.
    """
    project_id = seed_project(app, "R")
    task = seed_task(app, project_id, items=6)
    runtime = app.state.runtime
    with runtime.session_factory() as session:
        ids = list(
            session.scalars(select(Item.id).where(Item.task_id == task.task.id).order_by(Item.position))
        )
    sleeper = runtime.runner.submit(DEBUG_SLEEP_KIND, {"steps": 2000, "delay": 0.05})
    entries = [{"item_id": item_id, "content_hash": HASH, "path": "p"} for item_id in ids]
    run = runtime.runner.submit(
        WORKFLOW_RUN_KIND,
        {"workflow_version": 1, "item_count": 6},
        project_id=project_id,
        after=sleeper.id,
        large_input={"items": entries},
    )
    finished = {
        ids[0]: [region("car"), region("car"), region("bus")],
        ids[1]: [],
        ids[2]: None,
        ids[3]: [region("bus")],
    }
    write_run(runtime.activities_dir, ids, finished, run.id)
    return StoredRun(run.id, ids, sleeper.id)
