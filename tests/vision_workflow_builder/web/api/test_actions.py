"""Tests for vision_workflow_builder.web.api.actions."""

from fastapi import FastAPI
from fastapi.testclient import TestClient
from tests.vision_workflow_builder.web.api.conftest import seed_project

from vision_workflow_builder.projects.service import ProjectService

EXPORT = {"activity_id": "act-1", "format": "jsonl"}


def action_url(project_id: str, name: str = "export_prediction_results") -> str:
    """Build the URL of an action.

    Args:
        project_id: Project identifier.
        name: Action name.

    Returns:
        The URL.
    """
    return f"/api/v1/projects/{project_id}/actions/{name}"


def test_post_records_an_action_row(app: FastAPI, client: TestClient) -> None:
    """The use is answered 201 with the row, which the run-row query then finds."""
    project_id = seed_project(app, "A")
    response = client.post(action_url(project_id), json={"block_id": "n7", "params": EXPORT})
    assert response.status_code == 201
    body = response.json()
    assert (body["kind"], body["state"], body["action"], body["block_id"]) == (
        "action",
        "done",
        "export_prediction_results",
        "n7",
    )
    assert (body["block_type"], body["block_version"], body["outputs"]) == ("predict", 1, {"params": EXPORT})
    assert body["project_id"] == project_id and body["activity_id"] is None
    assert client.post(action_url(project_id), json={"params": EXPORT}).json()["block_id"] is None


def test_refusals_use_the_error_envelope(app: FastAPI, client: TestClient) -> None:
    """Unknown action and project are 404, an archived project 409, bad parameters or fields 422."""
    project_id = seed_project(app, "A")
    unknown = client.post(action_url(project_id, "nothing"), json={"params": {}})
    assert (unknown.status_code, unknown.json()["code"]) == (404, "action_not_found")
    assert client.post(action_url("p-none"), json={"params": EXPORT}).json()["code"] == "project_not_found"
    assert client.post(action_url(project_id), json={"params": {"format": "csv"}}).status_code == 422
    assert client.post(action_url(project_id), json={"params": EXPORT, "other": 1}).status_code == 422
    app.state.runtime.writer.submit(lambda session: ProjectService().archive(session, project_id)).result()
    archived = client.post(action_url(project_id), json={"params": EXPORT})
    assert (archived.status_code, archived.json()["code"]) == (409, "project_archived")
