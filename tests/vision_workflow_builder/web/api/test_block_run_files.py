"""Tests for vision_workflow_builder.web.api.block_run_files."""

from functools import partial

from fastapi import FastAPI
from fastapi.testclient import TestClient
from tests.vision_workflow_builder.conftest import FakeClock
from tests.vision_workflow_builder.orchestration.test_run_file_actions import add_runs
from tests.vision_workflow_builder.web.api.conftest import seed_project

BASE = "/api/v1/projects/{project_id}"


def seeded(app: FastAPI, **post: str) -> tuple[str, str]:
    """Create a project with the runs of ``add_runs`` through the writer.

    Args:
        app: Started app.
        **post: Columns of the reading run ``b3`` to override.

    Returns:
        The project id and the URL of its block runs.
    """
    project_id = seed_project(app, "S")
    workspace = app.state.settings.workspace_dir
    app.state.runtime.writer.submit(
        partial(add_runs, clock=FakeClock(), workspace=workspace, project_id=project_id, **post)
    ).result()
    return project_id, f"{BASE.format(project_id=project_id)}/block-runs"


def test_dependents_and_storage_totals(app: FastAPI, client: TestClient) -> None:
    """The dependents of a run and the project totals are read."""
    project_id, runs = seeded(app)
    assert client.get(f"{runs}/b2/dependents").json() == [
        {"block_run_id": "b3", "block_id": "post", "kind": "block"}
    ]
    body = client.get(f"/api/v1/projects/{project_id}/storage").json()
    assert (body["bytes_output"], body["bytes_tmp"], body["bytes_items"]) == (5, 7, 0)


def test_files_are_cleared_and_deleted(app: FastAPI, client: TestClient) -> None:
    """Clear, delete input and delete output return the run with its new state and sizes."""
    _, runs = seeded(app)
    cleared = client.post(f"{runs}/b2/files/clear-tmp").json()
    assert (cleared["bytes_tmp"], cleared["bytes_output"]) == (0, 5)
    assert client.post(f"{runs}/b2/files/delete-input").json()["bytes_input"] == 0
    removed = client.post(f"{runs}/b2/files/delete-output").json()
    assert (removed["state"], removed["bytes_output"]) == ("output_removed", 0)


def test_removal_errors_use_the_envelope(app: FastAPI, client: TestClient) -> None:
    """Active dependents, Import output and unknown runs give 409, 409 and 404 codes."""
    _, runs = seeded(app, state="queued")
    busy = client.post(f"{runs}/b2/files/delete-output")
    assert (busy.status_code, busy.json()["code"]) == (409, "block_run_active")
    imported = client.post(f"{runs}/b1/files/delete-output")
    assert (imported.status_code, imported.json()["code"]) == (409, "run_output_not_deletable")
    missing = client.post(f"{runs}/nope/files/clear-tmp")
    assert (missing.status_code, missing.json()["code"]) == (404, "block_run_not_found")
    assert client.get(f"{runs}/nope/dependents").status_code == 404
