"""Tests for vision_workflow_builder.web.api.workflow_tests."""

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import select
from tests.vision_workflow_builder.web.api.test_predictions import NO_OUTPUT_DOCUMENT, OUTPUT_DOCUMENT

from vision_workflow_builder.storage.project_tables import Item

from .conftest import seed_project, seed_task


def first_item(app: FastAPI, task_id: str) -> str:
    """Read the id of the first item of a task.

    Args:
        app: Started app.
        task_id: Task.

    Returns:
        The item id.
    """
    with app.state.runtime.session_factory() as session:
        return str(session.scalar(select(Item.id).where(Item.task_id == task_id).order_by(Item.position)))


def test_a_draft_is_queued_as_an_interactive_test_and_no_version_is_saved(
    app: FastAPI, client: TestClient
) -> None:
    """The endpoint answers 202 with a ``workflow.test`` activity; the project still has no version."""
    project_id = seed_project(app, "P")
    item_id = first_item(app, seed_task(app, project_id, items=2).task.id)
    body = {"document": OUTPUT_DOCUMENT, "item_id": item_id}
    response = client.post(f"/api/v1/projects/{project_id}/workflow/test", json=body)
    assert response.status_code == 202, response.text
    activity = response.json()
    assert (activity["kind"], activity["priority"]) == ("workflow.test", "interactive")
    assert activity["params"]["item_id"] == item_id and activity["params"]["base_number"] is None
    versions = client.get(f"/api/v1/projects/{project_id}/workflow/versions").json()
    assert versions["items"] == []


def test_an_invalid_draft_answers_422_with_its_issues(app: FastAPI, client: TestClient) -> None:
    """A graph with issues is refused before anything is queued."""
    project_id = seed_project(app, "P")
    item_id = first_item(app, seed_task(app, project_id, items=1).task.id)
    document = {**NO_OUTPUT_DOCUMENT, "nodes": [{"id": "out", "block": "output@1"}]}
    response = client.post(
        f"/api/v1/projects/{project_id}/workflow/test", json={"document": document, "item_id": item_id}
    )
    assert response.status_code == 422, response.text
    assert response.json()["code"] == "workflow_invalid" and response.json()["params"]["issues"]
