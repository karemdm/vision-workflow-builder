"""Tests for vision_workflow_builder.web.api.pipeline_versions.

The shared version behaviour (equal hash answers 200, paging, concurrent saves) is tested once through
the workflow routes; these tests check the canvas routes and their codes
(docs/design/13-slice1-contracts.md §7.1).
"""

import copy
import json
from pathlib import Path
from typing import Any

from fastapi import FastAPI
from fastapi.testclient import TestClient
from tests.vision_workflow_builder.web.api.conftest import seed_project, seed_task

from vision_workflow_builder.projects.service import ProjectService

BASE = "/api/v1/projects"
GOLDEN = Path(__file__).parents[3] / "fixtures" / "pipeline_document.json"


def golden() -> dict[str, Any]:
    """Read the document fixture shared with the frontend.

    Returns:
        A fresh copy of the decoded document.
    """
    return copy.deepcopy(json.loads(GOLDEN.read_text(encoding="utf-8")))


def canvas_url(client: TestClient) -> str:
    """Create a project and return the base URL of its canvas routes.

    Args:
        client: Test client.

    Returns:
        ``/api/v1/projects/<id>/pipeline``.
    """
    response = client.post(BASE, json={"name": "P"})
    assert response.status_code == 201, response.text
    return f"{BASE}/{response.json()['id']}/pipeline"


def test_save_list_and_read_canvas_versions(client: TestClient) -> None:
    """A valid canvas saves as v1, an equal one keeps the number, and it reads back every way."""
    url = canvas_url(client)
    saved = client.post(f"{url}/versions", json={"document": golden(), "base_number": None, "note": "first"})
    assert saved.status_code == 201, saved.text
    body = saved.json()
    assert (body["number"], body["note"], body["document"]) == (1, "first", golden())
    again = client.post(f"{url}/versions", json={"document": golden(), "base_number": 1})
    assert again.status_code == 200 and again.json() == body
    assert client.get(f"{url}/versions/latest").json() == body
    assert client.get(f"{url}/versions/1").json() == body
    page = client.get(f"{url}/versions").json()
    assert [item["number"] for item in page["items"]] == [1] and "document" not in page["items"][0]


def test_stale_base_is_a_409_with_the_latest_number(client: TestClient) -> None:
    """Saving from an older base than the latest canvas version is refused."""
    url = canvas_url(client)
    client.post(f"{url}/versions", json={"document": golden(), "base_number": None})
    changed = golden()
    changed["nodes"][0]["title"] = "Street"
    refused = client.post(f"{url}/versions", json={"document": changed, "base_number": None})
    assert refused.status_code == 409
    assert refused.json()["code"] == "pipeline_version_conflict"
    assert refused.json()["params"]["latest_number"] == 1


def test_invalid_save_is_a_422_with_the_issues(client: TestClient) -> None:
    """A loop or a misshapen document is refused with ``pipeline_invalid`` and located issues."""
    url = canvas_url(client)
    document = golden()
    document["nodes"][1]["block"] = "nope@1"
    refused = client.post(f"{url}/versions", json={"document": document})
    assert refused.status_code == 422 and refused.json()["code"] == "pipeline_invalid"
    assert refused.json()["params"]["issues"] == [
        {
            "code": "pipeline_unknown_block",
            "message": "block nope@1 is not known",
            "node_id": "predict_1",
            "edge_id": None,
            "port": None,
            "field": None,
        }
    ]
    misshapen = client.post(f"{url}/versions", json={"document": {"schema_version": 1, "nodes": 3}})
    assert misshapen.status_code == 422 and misshapen.json()["code"] == "pipeline_invalid"


def test_missing_versions_are_404(client: TestClient) -> None:
    """A project without a canvas, or a number never saved, is ``pipeline_version_not_found``."""
    url = canvas_url(client)
    for path in ("latest", "3"):
        missing = client.get(f"{url}/versions/{path}")
        assert missing.status_code == 404 and missing.json()["code"] == "pipeline_version_not_found"


def test_validate_reports_the_issues_of_a_draft(client: TestClient) -> None:
    """An invalid draft is not an HTTP error: it answers 200 with its issues; a valid one has none."""
    url = canvas_url(client)
    assert client.post(f"{url}/validate", json={"document": golden()}).json() == {"valid": True, "issues": []}
    draft = golden()
    draft["edges"][0]["target"]["port"] = "model"
    checked = client.post(f"{url}/validate", json={"document": draft})
    assert checked.status_code == 200
    assert checked.json()["valid"] is False
    assert [issue["code"] for issue in checked.json()["issues"]] == ["port_kind_mismatch"]


def test_convert_saves_canvas_v1_once(app: FastAPI, client: TestClient) -> None:
    """A task gives canvas v1 once with an up-to-date Import block; a second call converts nothing."""
    project_id = seed_project(app, "Old")
    seed_task(app, project_id)
    url = f"{BASE}/{project_id}/pipeline/convert"
    first = client.post(url)
    assert first.status_code == 200 and first.json() == {"converted": True, "version_number": 1}
    assert client.post(url).json() == {"converted": False, "version_number": 1}
    latest = client.get(f"{BASE}/{project_id}/pipeline/versions/latest").json()
    assert [node["id"] for node in latest["document"]["nodes"]] == ["import_1"]
    state = client.get(f"{BASE}/{project_id}/pipeline/state").json()
    assert state["blocks"]["import_1"]["state"] == "up_to_date"


def test_convert_refusals_use_the_error_envelope(app: FastAPI, client: TestClient) -> None:
    """A missing project is a 404 and an archived one a 409, both with today's envelope."""
    assert client.post(f"{BASE}/nope/pipeline/convert").json()["code"] == "project_not_found"
    project_id = seed_project(app, "Shelved")
    app.state.runtime.writer.submit(lambda session: ProjectService().archive(session, project_id)).result()
    refused = client.post(f"{BASE}/{project_id}/pipeline/convert")
    assert refused.status_code == 409 and refused.json()["code"] == "project_archived"
