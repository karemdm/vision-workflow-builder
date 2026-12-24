"""Tests for vision_workflow_builder.web.api.workflow_versions."""

from pathlib import Path
from typing import Any

from fastapi import FastAPI
from fastapi.testclient import TestClient
from tests.fixtures.workflow.blocks import cascade_workflow, gated_workflow, make_registry

from vision_workflow_builder.core.config import Settings
from vision_workflow_builder.web.app import create_app
from vision_workflow_builder.workflow.registry import BlockRegistry
from vision_workflow_builder.workflow.serialization import workflow_hash, workflow_to_document

BASE = "/api/v1/projects"


def make_project(client: TestClient) -> str:
    """Create a project through the API.

    Args:
        client: Test client.

    Returns:
        The project id.
    """
    response = client.post(BASE, json={"name": "P"})
    assert response.status_code == 201, response.text
    return str(response.json()["id"])


def test_save_and_load_back_identical(client: TestClient) -> None:
    """A saved version loads back by number and as latest with the same document and hash."""
    pid = make_project(client)
    url = f"{BASE}/{pid}/workflow/versions"
    document = workflow_to_document(cascade_workflow())
    saved = client.post(url, json={"document": document, "note": "first"})
    assert saved.status_code == 201, saved.text
    body = saved.json()
    assert (body["number"], body["note"], body["document"]) == (1, "first", document)
    assert body["content_hash"] == workflow_hash(cascade_workflow())
    assert client.get(f"{url}/1").json() == body
    assert client.get(f"{url}/latest").json() == body


def test_same_document_returns_the_latest_with_200(client: TestClient) -> None:
    """Saving the latest document again adds nothing and answers 200."""
    pid = make_project(client)
    url = f"{BASE}/{pid}/workflow/versions"
    document = workflow_to_document(cascade_workflow())
    first = client.post(url, json={"document": document}).json()
    again = client.post(url, json={"document": document})
    assert again.status_code == 200 and again.json() == first
    assert client.get(url).json()["total"] == 1


def test_list_is_paged_newest_first_without_documents(client: TestClient) -> None:
    """The list carries summaries and pages with a cursor."""
    pid = make_project(client)
    url = f"{BASE}/{pid}/workflow/versions"
    for workflow in (cascade_workflow(), gated_workflow()):
        client.post(url, json={"document": workflow_to_document(workflow)})
    page = client.get(url, params={"limit": 1}).json()
    assert [item["number"] for item in page["items"]] == [2]
    assert "document" not in page["items"][0] and page["total"] == 2 and not page["total_is_estimate"]
    rest = client.get(url, params={"limit": 1, "cursor": page["next_cursor"]}).json()
    assert [item["number"] for item in rest["items"]] == [1] and rest["next_cursor"] is None


def test_errors_use_the_envelope(client: TestClient) -> None:
    """Bad documents, missing versions, archived and unknown projects give coded errors."""
    pid = make_project(client)
    url = f"{BASE}/{pid}/workflow/versions"
    bad = client.post(url, json={"document": {"schema_version": 1, "nodes": 3}})
    assert bad.status_code == 422 and bad.json()["code"] == "validation_error"
    assert bad.json()["params"]["workflow_code"] == "workflow_invalid_document"
    assert client.post(url, json={"document": []}).status_code == 422
    for path in ("latest", "4"):
        missing = client.get(f"{url}/{path}")
        assert missing.status_code == 404 and missing.json()["code"] == "workflow_version_not_found"
    assert client.get(f"{url}/0").status_code == 422
    client.post(f"{BASE}/{pid}/archive")
    refused = client.post(url, json={"document": workflow_to_document(cascade_workflow())})
    assert refused.status_code == 409 and refused.json()["code"] == "project_archived"
    assert client.get(url).status_code == 200
    unknown = client.get(f"{BASE}/nope/workflow/versions")
    assert unknown.status_code == 404 and unknown.json()["code"] == "project_not_found"


def with_blocks(tmp_path: Path) -> TestClient:
    """Start a client on an app that knows the fake blocks.

    Args:
        tmp_path: Temporary folder.

    Returns:
        The client; the caller enters it.
    """
    app: FastAPI = create_app(Settings(workspace_dir=tmp_path), runtime=True, blocks=make_registry())
    return TestClient(app, base_url="http://localhost")


def test_valid_and_invalid_documents(tmp_path: Path) -> None:
    """Valid graphs answer ok; invalid ones list issues with node and port; nothing is saved."""
    with with_blocks(tmp_path) as client:
        pid = client.post(BASE, json={"name": "P"}).json()["id"]
        car = client.put(f"{BASE}/{pid}/classes", json={"classes": [{"name": "car"}]}).json()[0]["id"]
        url = f"{BASE}/{pid}/workflow/validate"
        nodes: list[dict[str, Any]] = [
            {"id": "in", "block": "image_input@1"},
            {"id": "slice", "block": "slice@1"},
            {"id": "det", "block": "fake_detect@1", "class_set": [car]},
        ]
        edge = {
            "id": "e1",
            "source": {"node": "in", "port": "image"},
            "target": {"node": "slice", "port": "image"},
        }
        document = {"schema_version": 1, "nodes": nodes, "edges": [edge]}
        body = client.post(url, json={"document": document}).json()
        assert body["valid"] is False
        assert body["issues"] == [
            {
                "code": "workflow_required_input_missing",
                "message": "required input 'tiles' of det is not connected",
                "node_id": "det",
                "edge_id": None,
                "port": "tiles",
                "params": {},
            }
        ]
        edge2 = {
            "id": "e2",
            "source": {"node": "slice", "port": "tiles"},
            "target": {"node": "det", "port": "tiles"},
        }
        fixed = {**document, "edges": [edge, edge2]}
        assert client.post(url, json={"document": fixed}).json() == {"valid": True, "issues": []}
        assert client.get(f"{BASE}/{pid}/workflow/versions").json()["total"] == 0
        client.post(f"{BASE}/{pid}/archive")
        assert client.post(url, json={"document": fixed}).json()["valid"] is True


def test_unparseable_document_is_an_issue(client: TestClient) -> None:
    """A document the engine cannot parse is a 200 with one issue."""
    pid = client.post(BASE, json={"name": "P"}).json()["id"]
    response = client.post(f"{BASE}/{pid}/workflow/validate", json={"document": {"nodes": 3}})
    assert response.status_code == 200
    (issue,) = response.json()["issues"]
    assert issue["code"] == "workflow_invalid_document" and issue["node_id"] is None


def test_validate_errors_use_the_envelope(client: TestClient) -> None:
    """A non-object document is a 422 and an unknown project a 404."""
    pid = client.post(BASE, json={"name": "P"}).json()["id"]
    assert client.post(f"{BASE}/{pid}/workflow/validate", json={"document": []}).status_code == 422
    unknown = client.post(f"{BASE}/nope/workflow/validate", json={"document": {}})
    assert unknown.status_code == 404 and unknown.json()["code"] == "project_not_found"


def test_default_registry_has_the_builtin_blocks(client: TestClient) -> None:
    """Without blocks passed to the app, the built-in blocks are known."""
    assert isinstance(client.app.state.blocks, BlockRegistry)  # type: ignore[attr-defined]
    assert len(client.app.state.blocks) == 3  # type: ignore[attr-defined]
