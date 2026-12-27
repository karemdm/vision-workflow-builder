"""Tests for vision_workflow_builder.web.api.pipeline_runs: run, dry-run plan, refusals and cancels."""

from functools import partial
from pathlib import Path
from typing import Any

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session
from tests.vision_workflow_builder.conftest import FakeClock
from tests.vision_workflow_builder.media.conftest import write_image
from tests.vision_workflow_builder.orchestration.test_fingerprints import canvas
from tests.vision_workflow_builder.storage.test_pipeline_tables import version
from tests.vision_workflow_builder.storage.test_run_tables import block_run, insert
from tests.vision_workflow_builder.web.api.conftest import seed_project


def save_canvas(session: Session, project_id: str, number: int, document: dict[str, Any]) -> None:
    """Insert a canvas version (writer task).

    Args:
        session: Write session.
        project_id: Project.
        number: Version number.
        document: The canvas.
    """
    row = version(project_id, number, FakeClock())
    row.document = document
    insert(session, row)


def import_node(source: str | None) -> dict[str, Any]:
    """Build an Import node.

    Args:
        source: Its source folder, or ``None`` for none.

    Returns:
        The node.
    """
    params = {} if source is None else {"source_path": source}
    return {"id": "imp", "block": "import_data@1", "params": params}


def seeded(app: FastAPI, tmp_path: Path, source: bool = True) -> str:
    """Create a project whose canvas version 1 holds one Import block.

    Args:
        app: Started app.
        tmp_path: Temporary folder (the source folder goes in it).
        source: Whether the block names a folder with one image.

    Returns:
        The project id.
    """
    folder = tmp_path / "photos"
    folder.mkdir()
    write_image(folder / "a.png")
    project_id = seed_project(app, "R")
    document = canvas(import_node(str(folder) if source else None))
    app.state.runtime.writer.submit(
        partial(save_canvas, project_id=project_id, number=1, document=document)
    ).result()
    return project_id


def test_dry_run_answers_the_plan_and_runs_nothing(app: FastAPI, client: TestClient, tmp_path: Path) -> None:
    """A dry run answers 200 with the plan; no pipeline run is stored."""
    project_id = seeded(app, tmp_path)
    base = f"/api/v1/projects/{project_id}/pipeline"
    response = client.post(f"{base}/runs", json={"version_number": 1, "scope": "all", "dry_run": True})
    assert response.status_code == 200
    assert response.json() == {
        "blocks": [
            {
                "block_id": "imp",
                "will_run": True,
                "reasons": ["never_run"],
                "flags": {"gpu": False, "human": False, "weights": False, "licence": False},
            }
        ]
    }
    assert client.get(f"{base}/runs").json()["items"] == []


def test_run_answers_the_pipeline_run_and_publishes_live_events(
    app: FastAPI, client: TestClient, tmp_path: Path
) -> None:
    """A run answers 202 with its block runs; a second one is refused; Stop answers the run; events flow."""
    project_id = seeded(app, tmp_path)
    base = f"/api/v1/projects/{project_id}/pipeline"
    response = client.post(
        f"{base}/runs", json={"version_number": 1, "scope": "block", "root_block_id": "imp"}
    )
    assert response.status_code == 202
    run = response.json()
    assert (run["state"], run["scope"], [row["block_id"] for row in run["block_runs"]]) == (
        "running",
        "block",
        ["imp"],
    )
    again = client.post(f"{base}/runs", json={"version_number": 1, "scope": "all"})
    assert (again.status_code, again.json()["code"]) == (409, "pipeline_run_active")
    stopped = client.post(f"{base}/runs/{run['id']}/cancel")
    assert (stopped.status_code, stopped.json()["id"]) == (200, run["id"])
    events, _gap = app.state.events.events_after(0)
    types = {event.type for event in events}
    assert {"pipeline.saved", "pipeline_run.updated", "block_run.updated"} <= types


def test_run_refusals(app: FastAPI, client: TestClient, tmp_path: Path) -> None:
    """An old version conflicts, a missing source is not ready, an invalid canvas or body is refused."""
    project_id = seeded(app, tmp_path, source=False)
    url = f"/api/v1/projects/{project_id}/pipeline/runs"
    conflict = client.post(url, json={"version_number": 2, "scope": "all"})
    assert (conflict.status_code, conflict.json()["params"]["latest_number"]) == (409, 1)
    not_ready = client.post(url, json={"version_number": 1, "scope": "all", "dry_run": True})
    assert (not_ready.status_code, not_ready.json()["code"]) == (409, "input_not_ready")
    assert not_ready.json()["params"] == {"block_id": "imp", "field": "source_path"}
    invalid_canvas = canvas({"id": "x", "block": "later@1"})
    app.state.runtime.writer.submit(
        partial(save_canvas, project_id=project_id, number=2, document=invalid_canvas)
    ).result()
    invalid = client.post(url, json={"version_number": 2, "scope": "all"})
    assert (invalid.status_code, invalid.json()["code"]) == (422, "pipeline_invalid")
    assert client.post(url, json={"version_number": 2, "scope": "sideways"}).status_code == 422


def test_a_plan_where_nothing_runs_is_stored_done_and_cannot_be_stopped(
    app: FastAPI, client: TestClient, tmp_path: Path
) -> None:
    """Every block skipped: 202 with a done run; Stop is refused as finished; a waiting block run cancels."""
    project_id = seeded(app, tmp_path)
    base = f"/api/v1/projects/{project_id}"
    body = {"version_number": 1, "scope": "selected", "block_ids": ["imp"], "skip_block_ids": ["imp"]}
    run = client.post(f"{base}/pipeline/runs", json=body).json()
    assert (run["state"], run["block_runs"]) == ("done", [])
    refused = client.post(f"{base}/pipeline/runs/{run['id']}/cancel")
    assert (refused.status_code, refused.json()["code"]) == (409, "pipeline_run_finished")
    clock = FakeClock()
    rows = [
        block_run(project_id, clock, id="b8", block_id="imp", state="waiting_deps"),
        block_run(project_id, clock, id="b9", block_id="imp", state="done"),
    ]
    app.state.runtime.writer.submit(lambda session: insert(session, *rows)).result()
    cancelled = client.post(f"{base}/block-runs/b8/cancel")
    assert (cancelled.status_code, cancelled.json()["state"]) == (200, "cancelled")
    finished = client.post(f"{base}/block-runs/b9/cancel")
    assert (finished.status_code, finished.json()["code"]) == (409, "block_run_finished")
    assert client.post(f"{base}/block-runs/nope/cancel").status_code == 404
