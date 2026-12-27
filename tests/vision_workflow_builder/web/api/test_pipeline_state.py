"""Tests for vision_workflow_builder.web.api.pipeline_state."""

from functools import partial

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session
from tests.vision_workflow_builder.conftest import FakeClock
from tests.vision_workflow_builder.orchestration.test_fingerprints import IMPORT_NODE, canvas
from tests.vision_workflow_builder.storage.test_pipeline_tables import version
from tests.vision_workflow_builder.storage.test_run_tables import artifact, block_run, insert, pipeline_run
from tests.vision_workflow_builder.web.api.conftest import seed_project

from vision_workflow_builder.storage.run_tables import BlockRunInput

BLOCK_KEYS = {"state", "stale_reasons", "progress", "eta_seconds", "last_run", "active_run_id", "key_count"}


def write_runs(session: Session, project_id: str) -> None:
    """Insert a one-block canvas, a failed pipeline run of two block runs, and an action row.

    Args:
        session: Write session.
        project_id: Project.
    """
    clock = FakeClock()
    row = version(project_id, 1, clock)
    row.document = canvas(IMPORT_NODE)
    insert(
        session,
        row,
        pipeline_run(project_id, clock, state="failed"),
        block_run(project_id, clock, id="b1", block_id="imp", state="failed", pipeline_run_id="r1"),
        block_run(project_id, clock, id="b2", block_id="pre", state="cancelled", pipeline_run_id="r1"),
        block_run(project_id, clock, id="x1", kind="action", block_id=None, action="export", state="done"),
        artifact("b1", clock, id="art1"),
        BlockRunInput(block_run_id="b2", port="items", upstream_block_run_id="b1"),
    )


def seeded(app: FastAPI) -> str:
    """Create a project with the rows of ``write_runs``.

    Args:
        app: Started app.

    Returns:
        The project id.
    """
    project_id = seed_project(app, "S")
    app.state.runtime.writer.submit(partial(write_runs, project_id=project_id)).result()
    return project_id


def test_state_payload_shape(app: FastAPI, client: TestClient) -> None:
    """The payload has the contract keys; each block entry and its last run have theirs."""
    project_id = seeded(app)
    body = client.get(f"/api/v1/projects/{project_id}/pipeline/state").json()
    assert set(body) == {"version_number", "store_revision", "blocks", "active_pipeline_run"}
    assert (body["version_number"], body["store_revision"], body["active_pipeline_run"]) == (1, 0, None)
    entry = body["blocks"]["imp"]
    assert set(entry) == BLOCK_KEYS and entry["state"] == "failed"
    assert (
        set(entry["last_run"]) == {"id", "state", "finished_at", "error"} and entry["last_run"]["id"] == "b1"
    )
    missing = client.get("/api/v1/projects/p-none/pipeline/state")
    assert (missing.status_code, missing.json()["code"]) == (404, "project_not_found")


def test_run_history_and_block_run_lists(app: FastAPI, client: TestClient) -> None:
    """Pipeline runs and block runs list as pages; details carry block runs, artifacts and inputs; 404s."""
    project_id = seeded(app)
    base = f"/api/v1/projects/{project_id}"
    history = client.get(f"{base}/pipeline/runs").json()
    assert [run["id"] for run in history["items"]] == ["r1"] and history["next_cursor"] is None
    run = client.get(f"{base}/pipeline/runs/r1").json()
    assert (run["state"], [row["id"] for row in run["block_runs"]]) == ("failed", ["b1", "b2"])
    rows = client.get(f"{base}/block-runs").json()["items"]
    assert [row["id"] for row in rows] == ["x1", "b2", "b1"]
    actions = client.get(f"{base}/block-runs", params={"kind": "action"}).json()["items"]
    assert [row["id"] for row in actions] == ["x1"]
    by_block = client.get(f"{base}/block-runs", params={"block_id": "pre", "limit": 1}).json()
    assert [row["id"] for row in by_block["items"]] == ["b2"]
    detail = client.get(f"{base}/block-runs/b2").json()
    assert detail["inputs"] == [
        {"port": "items", "upstream_block_run_id": "b1", "upstream_fingerprint": None}
    ]
    assert [item["id"] for item in client.get(f"{base}/block-runs/b1").json()["artifacts"]] == ["art1"]
    assert client.get(f"{base}/block-runs", params={"kind": "other"}).status_code == 422
    for path, code in (
        ("pipeline/runs/nope", "pipeline_run_not_found"),
        ("block-runs/nope", "block_run_not_found"),
    ):
        refused = client.get(f"{base}/{path}")
        assert (refused.status_code, refused.json()["code"]) == (404, code)
