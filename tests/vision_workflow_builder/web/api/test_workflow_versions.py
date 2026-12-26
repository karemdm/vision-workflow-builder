"""Tests for vision_workflow_builder.web.api.workflow_versions."""

from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Barrier
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from tests.fixtures.workflow.blocks import (
    cascade_workflow,
    fan_in_registry,
    input_chain_workflow,
    make_registry,
)

from vision_workflow_builder.core.config import Settings
from vision_workflow_builder.web.app import create_app
from vision_workflow_builder.workflow.blocks import builtin_registry
from vision_workflow_builder.workflow.hashing import canonical_json
from vision_workflow_builder.workflow.registry import BlockRegistry
from vision_workflow_builder.workflow.serialization import load_workflow, workflow_hash, workflow_to_document

BASE = "/api/v1/projects"


@pytest.fixture
def blocks_client(tmp_path: Path) -> Iterator[TestClient]:
    """Start a client on an app that knows the fake blocks.

    Args:
        tmp_path: Temporary folder.

    Yields:
        The test client.
    """
    app: FastAPI = create_app(Settings(workspace_dir=tmp_path), runtime=True, blocks=make_registry())
    with TestClient(app, base_url="http://localhost") as test_client:
        yield test_client


def valid_document(inputs: int = 1) -> dict[str, Any]:
    """Build a valid graph of unconnected image inputs (each count is a different document).

    Args:
        inputs: Number of ``image_input`` nodes.

    Returns:
        The workflow document.
    """
    nodes = [{"id": f"in{index}", "block": "image_input@1"} for index in range(inputs)]
    return {"schema_version": 1, "nodes": nodes, "edges": []}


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


def test_save_and_load_back_identical(blocks_client: TestClient) -> None:
    """A saved version loads back by number and as latest with the same document and hash."""
    client = blocks_client
    pid = make_project(client)
    url = f"{BASE}/{pid}/workflow/versions"
    workflow = load_workflow(canonical_json(valid_document()))
    saved = client.post(url, json={"document": valid_document(), "note": "first"})
    assert saved.status_code == 201, saved.text
    body = saved.json()
    assert (body["number"], body["note"], body["document"]) == (1, "first", workflow_to_document(workflow))
    assert body["content_hash"] == workflow_hash(workflow)
    assert client.get(f"{url}/1").json() == body
    assert client.get(f"{url}/latest").json() == body


def test_same_document_returns_the_latest_with_200(blocks_client: TestClient) -> None:
    """Saving the latest document again adds nothing and answers 200, even from an old base."""
    client = blocks_client
    pid = make_project(client)
    url = f"{BASE}/{pid}/workflow/versions"
    document = valid_document()
    first = client.post(url, json={"document": document}).json()
    again = client.post(url, json={"document": document, "base_number": 1})
    assert again.status_code == 200 and again.json() == first
    stale = client.post(url, json={"document": document, "base_number": 7})
    assert stale.status_code == 200 and stale.json() == first
    assert client.get(url).json()["total"] == 1


def test_list_is_paged_newest_first_without_documents(blocks_client: TestClient) -> None:
    """The list carries summaries and pages with a cursor."""
    client = blocks_client
    pid = make_project(client)
    url = f"{BASE}/{pid}/workflow/versions"
    for number, inputs in enumerate((1, 2)):
        client.post(url, json={"document": valid_document(inputs), "base_number": number or None})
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


def test_base_number_conflict_is_a_409_with_the_latest_number(blocks_client: TestClient) -> None:
    """A save from a stale base is refused; the right base, and no base on a new project, are accepted."""
    client = blocks_client
    url = f"{BASE}/{make_project(client)}/workflow/versions"
    assert client.post(url, json={"document": valid_document(1), "base_number": 1}).status_code == 409
    assert client.post(url, json={"document": valid_document(1), "base_number": None}).status_code == 201
    client.post(url, json={"document": valid_document(2), "base_number": 1})
    for base in (None, 1):
        refused = client.post(url, json={"document": valid_document(3), "base_number": base})
        assert refused.status_code == 409 and refused.json()["code"] == "workflow_version_conflict"
        assert refused.json()["params"]["latest_number"] == 2
        assert refused.json()["params"]["base_number"] == base
    assert client.get(url).json()["total"] == 2
    assert client.post(url, json={"document": valid_document(3), "base_number": 2}).json()["number"] == 3
    for bad in (0, -1, "x"):
        assert client.post(url, json={"document": valid_document(4), "base_number": bad}).status_code == 422


def test_concurrent_saves_from_the_same_base_have_one_winner(blocks_client: TestClient) -> None:
    """Only one of several simultaneous saves from the same base is stored; the rest get a conflict."""
    client = blocks_client
    url = f"{BASE}/{make_project(client)}/workflow/versions"
    client.post(url, json={"document": valid_document(1)})
    racers = 6
    barrier = Barrier(racers)

    def save(inputs: int) -> int:
        barrier.wait(timeout=10)
        return client.post(url, json={"document": valid_document(inputs), "base_number": 1}).status_code

    with ThreadPoolExecutor(max_workers=racers) as pool:
        statuses = sorted(pool.map(save, range(2, 2 + racers)))
    assert statuses == [201] + [409] * (racers - 1)
    assert client.get(url).json()["total"] == 2


def test_invalid_graph_is_refused_with_the_validate_issues(blocks_client: TestClient) -> None:
    """A graph with issues is not saved: 422 ``workflow_invalid`` carries the issues of ``/validate``."""
    client = blocks_client
    pid = make_project(client)
    document = {
        "schema_version": 1,
        "nodes": [{"id": "in", "block": "image_input@1"}, {"id": "out", "block": "report@1"}],
        "edges": [],
    }
    expected = client.post(f"{BASE}/{pid}/workflow/validate", json={"document": document}).json()["issues"]
    refused = client.post(f"{BASE}/{pid}/workflow/versions", json={"document": document})
    assert refused.status_code == 422 and refused.json()["code"] == "workflow_invalid"
    assert refused.json()["params"]["issues"] == expected != []
    assert client.get(f"{BASE}/{pid}/workflow/versions").json()["total"] == 0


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
    assert len(client.app.state.blocks) == len(builtin_registry())  # type: ignore[attr-defined]


def test_input_slice_stitch_nms_saves_with_the_catalog_and_a_second_input_is_refused(tmp_path: Path) -> None:
    """Input, Slice, Stitch and NMS (with a stand-in detector) are saved; a second Input is not."""
    app: FastAPI = create_app(Settings(workspace_dir=tmp_path), runtime=True, blocks=fan_in_registry())
    with TestClient(app, base_url="http://localhost") as client:
        pid = make_project(client)
        classes = client.put(f"{BASE}/{pid}/classes", json={"classes": [{"name": "car"}]}).json()
        document = workflow_to_document(input_chain_workflow())
        document["nodes"] = [
            {**item, "class_set": [classes[0]["id"]]} if item["id"] == "det" else item
            for item in document["nodes"]
        ]
        url = f"{BASE}/{pid}/workflow/versions"
        assert client.post(url, json={"document": document}).status_code == 201
        document["nodes"].append({"id": "in2", "block": "input@1"})
        refused = client.post(url, json={"document": document, "base_number": 1})
        assert refused.status_code == 422 and refused.json()["code"] == "workflow_invalid"
        (issue,) = refused.json()["params"]["issues"]
        assert (issue["code"], issue["node_id"]) == ("workflow_block_limit_exceeded", "in2")
        assert client.get(url).json()["total"] == 1


def test_validate_reports_an_unknown_detect_model_with_param_and_rule(tmp_path: Path) -> None:
    """The validate endpoint checks a Detect block's model against the imported models."""
    app: FastAPI = create_app(Settings(workspace_dir=tmp_path), runtime=True)
    with TestClient(app, base_url="http://localhost") as client:
        pid = make_project(client)
        car = client.put(f"{BASE}/{pid}/classes", json={"classes": [{"name": "car"}]}).json()[0]["id"]
        nodes = [
            {"id": "in", "block": "input@1"},
            {"id": "det", "block": "detect@1", "params": {"model_id": "gone"}, "class_set": [car]},
        ]
        link = {
            "id": "e1",
            "source": {"node": "in", "port": "image"},
            "target": {"node": "det", "port": "image"},
        }
        document = {"schema_version": 1, "nodes": nodes, "edges": [link]}
        body = client.post(f"{BASE}/{pid}/workflow/validate", json={"document": document}).json()
        (issue,) = body["issues"]
        assert (issue["code"], issue["node_id"], issue["params"]) == (
            "workflow_model_not_found",
            "det",
            {"param": "model_id", "rule": "model_not_found"},
        )
        saved = client.post(f"{BASE}/{pid}/workflow/versions", json={"document": document})
        assert saved.status_code == 422 and saved.json()["params"]["issues"][0]["code"] == issue["code"]
