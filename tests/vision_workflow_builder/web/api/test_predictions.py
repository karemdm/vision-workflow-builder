"""Tests for vision_workflow_builder.web.api.predictions."""

from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import select

from vision_workflow_builder.storage.project_tables import Item

from .conftest import seed_project, seed_task

BASE = "/api/v1/projects"
OUTPUT_DOCUMENT: dict[str, Any] = {
    "schema_version": 1,
    "nodes": [{"id": "in", "block": "input@1"}, {"id": "out", "block": "output@1"}],
    "edges": [
        {"id": "e1", "source": {"node": "in", "port": "image"}, "target": {"node": "out", "port": "image"}}
    ],
}
NO_OUTPUT_DOCUMENT: dict[str, Any] = {
    "schema_version": 1,
    "nodes": [{"id": "in", "block": "input@1"}],
    "edges": [],
}


def save_version(client: TestClient, project_id: str, document: dict[str, Any], base: int | None) -> None:
    """Save a workflow version through the API.

    Args:
        client: Test client.
        project_id: Project.
        document: Workflow document.
        base: Number of the latest version, if any.
    """
    response = client.post(
        f"{BASE}/{project_id}/workflow/versions", json={"document": document, "base_number": base}
    )
    assert response.status_code == 201, response.text


def start(client: TestClient, project_id: str, body: dict[str, Any]) -> Any:
    """Post a prediction request.

    Args:
        client: Test client.
        project_id: Project.
        body: Request body.

    Returns:
        The response.
    """
    return client.post(f"{BASE}/{project_id}/predictions", json=body)


@pytest.fixture
def setup(app: FastAPI, client: TestClient) -> dict[str, Any]:
    """Create a project with two workflow versions (with and without Output) and a task of 5 items.

    Args:
        app: Started app.
        client: Test client.

    Returns:
        The project id, the task and its jobs.
    """
    project_id = seed_project(app, "P")
    save_version(client, project_id, OUTPUT_DOCUMENT, None)
    save_version(client, project_id, NO_OUTPUT_DOCUMENT, 1)
    task = seed_task(app, project_id, items=5, job_size=2)
    return {"project_id": project_id, "task": task.task, "jobs": task.jobs}


def test_task_scope_runs_the_chosen_version_with_the_scope_in_the_summary(
    client: TestClient, setup: dict[str, Any]
) -> None:
    """A task scope answers 202 with a workflow.run activity that names the scope and the version."""
    task = setup["task"]
    response = start(
        client, setup["project_id"], {"version_number": 1, "scope": {"kind": "task", "task_id": task.id}}
    )
    assert response.status_code == 202, response.text
    body = response.json()
    assert body["kind"] == "workflow.run" and body["project_id"] == setup["project_id"]
    assert body["priority"] == "normal"
    assert body["params"]["workflow_version"] == 1 and body["params"]["item_count"] == 5
    assert body["params"]["scope"] == {"kind": "task", "id": task.id, "label": task.name}


def test_job_scope_covers_only_the_items_of_the_job(client: TestClient, setup: dict[str, Any]) -> None:
    """The second job of a 5-item task with job size 2 holds items at positions 2 and 3."""
    job = setup["jobs"][1]
    response = start(
        client, setup["project_id"], {"version_number": 1, "scope": {"kind": "job", "job_id": job.id}}
    )
    assert response.status_code == 202, response.text
    params = response.json()["params"]
    assert params["item_count"] == 2
    assert params["scope"] == {"kind": "job", "id": job.id, "label": f"{setup['task'].name} / 2"}


def test_items_scope_keeps_the_given_ids_and_defaults_to_the_latest_version(
    app: FastAPI, client: TestClient
) -> None:
    """Picked items run once each, and without a version the latest (here with an Output block) is used."""
    project_id = seed_project(app, "Q")
    save_version(client, project_id, NO_OUTPUT_DOCUMENT, None)
    save_version(client, project_id, OUTPUT_DOCUMENT, 1)
    task = seed_task(app, project_id, items=3)
    with app.state.runtime.session_factory() as session:
        ids = list(
            session.scalars(select(Item.id).where(Item.task_id == task.task.id).order_by(Item.position))
        )
    scope = {"kind": "items", "item_ids": [ids[2], ids[0], ids[2]]}
    response = start(client, project_id, {"scope": scope})
    assert response.status_code == 202, response.text
    params = response.json()["params"]
    assert params["workflow_version"] == 2 and params["item_count"] == 2
    assert params["scope"] == {"kind": "items", "id": None, "label": "2 items"}


@pytest.mark.parametrize(
    ("version", "status", "code"),
    [(2, 422, "prediction_no_output"), (9, 404, "workflow_version_not_found")],
)
def test_version_checks(
    client: TestClient, setup: dict[str, Any], version: int, status: int, code: str
) -> None:
    """A version without an Output block is 422 and an unknown one is 404."""
    scope = {"kind": "task", "task_id": setup["task"].id}
    response = start(client, setup["project_id"], {"version_number": version, "scope": scope})
    assert (response.status_code, response.json()["code"]) == (status, code)


def test_latest_version_without_output_is_refused(
    app: FastAPI, client: TestClient, setup: dict[str, Any]
) -> None:
    """Without a version number the latest one is checked (version 2 has no Output block)."""
    scope = {"kind": "task", "task_id": setup["task"].id}
    response = start(client, setup["project_id"], {"scope": scope})
    assert response.status_code == 422 and response.json()["code"] == "prediction_no_output"
    assert response.json()["params"] == {"version_number": 2}


@pytest.mark.parametrize(
    ("scope", "status", "code"),
    [
        ({"kind": "task", "task_id": "nope"}, 404, "task_not_found"),
        ({"kind": "job", "job_id": "nope"}, 404, "job_not_found"),
        ({"kind": "items", "item_ids": []}, 422, "validation_error"),
        ({"kind": "items", "item_ids": ["nope"]}, 422, "validation_error"),
        ({"kind": "task"}, 422, "validation_error"),
        ({"kind": "task", "task_id": "x", "job_id": "y"}, 422, "validation_error"),
        ({"kind": "items"}, 422, "validation_error"),
    ],
)
def test_scope_errors(
    client: TestClient, setup: dict[str, Any], scope: dict[str, Any], status: int, code: str
) -> None:
    """Unknown ids are 404, empty or malformed scopes are 422."""
    response = start(client, setup["project_id"], {"version_number": 1, "scope": scope})
    assert (response.status_code, response.json()["code"]) == (status, code)


def test_scope_of_another_project_is_not_found(
    app: FastAPI, client: TestClient, setup: dict[str, Any]
) -> None:
    """A task of another project cannot be run from this one."""
    other = seed_project(app, "Other")
    save_version(client, other, OUTPUT_DOCUMENT, None)
    scope = {"kind": "task", "task_id": setup["task"].id}
    response = start(client, other, {"scope": scope})
    assert response.status_code == 404 and response.json()["code"] == "task_not_found"


def test_the_priority_cannot_be_chosen(client: TestClient, setup: dict[str, Any]) -> None:
    """The body has no priority field: it is always normal."""
    scope = {"kind": "task", "task_id": setup["task"].id}
    assert start(client, setup["project_id"], {"scope": scope, "priority": "high"}).status_code == 422


def test_unknown_and_archived_projects(app: FastAPI, client: TestClient, setup: dict[str, Any]) -> None:
    """An unknown project is 404 and an archived one is 409 project_archived."""
    scope = {"kind": "task", "task_id": setup["task"].id}
    assert start(client, "nope", {"scope": scope}).json()["code"] == "project_not_found"
    archived = client.post(f"{BASE}/{setup['project_id']}/archive")
    assert archived.status_code == 200, archived.text
    response = start(client, setup["project_id"], {"version_number": 1, "scope": scope})
    assert (response.status_code, response.json()["code"]) == (409, "project_archived")
