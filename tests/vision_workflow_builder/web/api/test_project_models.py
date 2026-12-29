"""Tests for vision_workflow_builder.web.api.project_models and the project link of a model import."""

from pathlib import Path

from fastapi import FastAPI
from fastapi.testclient import TestClient
from tests.vision_workflow_builder.web.api.conftest import seed_project
from tests.vision_workflow_builder.web.api.test_models import NAMES, write_model

from vision_workflow_builder.projects.workflow_versions import WorkflowVersionService

MODELS = "/api/v1/models"


def project_url(project_id: str, *parts: str) -> str:
    """Build the URL of a project's model endpoint.

    Args:
        project_id: Project identifier.
        *parts: Extra path parts.

    Returns:
        The URL.
    """
    return "/".join([f"/api/v1/projects/{project_id}/models", *parts])


def import_model(client: TestClient, folder: Path, name: str, score: float, **params: str) -> dict[str, str]:
    """Import a distinct model, optionally for a project.

    Args:
        client: Test client.
        folder: Folder for the file.
        name: File name.
        score: Score that makes the file distinct.
        **params: Query parameters (``project_id``).

    Returns:
        The model.
    """
    path = write_model(folder, name, score, metadata=NAMES)
    response = client.post(MODELS + "/import", json={"path": str(path)}, params=params)
    assert response.status_code == 201
    return dict(response.json())


def test_link_list_and_remove(app: FastAPI, client: TestClient, tmp_path: Path) -> None:
    """PUT links (201, then 200), GET lists, DELETE removes the link only and is repeatable."""
    project_id = seed_project(app, "A")
    model = import_model(client, tmp_path, "a.onnx", 0.5)
    assert client.get(project_url(project_id)).json() == []
    first = client.put(project_url(project_id, model["id"]))
    assert (first.status_code, first.json()) == (201, model)
    assert client.put(project_url(project_id, model["id"])).status_code == 200
    assert client.get(project_url(project_id)).json() == [model]
    assert client.delete(project_url(project_id, model["id"])).status_code == 204
    assert client.delete(project_url(project_id, model["id"])).status_code == 204
    assert client.get(project_url(project_id)).json() == []
    assert client.get(f"{MODELS}/{model['id']}").json() == model


def test_unknown_targets_use_the_envelope(app: FastAPI, client: TestClient, tmp_path: Path) -> None:
    """An unknown project or model is 404; an archived project is 409."""
    project_id = seed_project(app, "A")
    model = import_model(client, tmp_path, "a.onnx", 0.5)
    assert client.get(project_url("gone")).json()["code"] == "project_not_found"
    assert client.put(project_url(project_id, "gone")).json()["code"] == "model_not_found"
    assert client.delete(project_url(project_id, "gone")).status_code == 404
    client.post(f"/api/v1/projects/{project_id}/archive")
    refused = client.put(project_url(project_id, model["id"]))
    assert (refused.status_code, refused.json()["code"]) == (409, "project_archived")


def test_remove_is_refused_while_a_block_uses_the_model(
    app: FastAPI, client: TestClient, tmp_path: Path
) -> None:
    """409 ``model_in_use`` lists the blocks; the link stays and is removable once the block lets go."""
    project_id = seed_project(app, "A")
    model = import_model(client, tmp_path, "a.onnx", 0.5, project_id=project_id)
    writer = app.state.runtime.writer
    versions = WorkflowVersionService()

    def save(model_id: str) -> None:
        """Save a one-block workflow that picks a model."""
        document = {"schema_version": 1, "edges": [], "nodes": []}
        document["nodes"] = [{"id": "det", "block": "detect@1", "params": {"model_id": model_id}}]
        writer.submit(lambda session: versions.save(session, project_id, document)).result()

    save(model["id"])
    refused = client.delete(project_url(project_id, model["id"]))
    assert refused.status_code == 409 and refused.json()["code"] == "model_in_use"
    assert refused.json()["params"]["blocks"] == [{"block_id": "det", "kind": "detect"}]
    assert client.get(project_url(project_id)).json() == [model]
    save("other")
    assert client.delete(project_url(project_id, model["id"])).status_code == 204


def test_import_with_a_project_links_the_model(app: FastAPI, client: TestClient, tmp_path: Path) -> None:
    """Import with ``project_id`` links the new model; a refused project leaves no model row."""
    project_id = seed_project(app, "A")
    model = import_model(client, tmp_path, "a.onnx", 0.5, project_id=project_id)
    assert client.get(project_url(project_id)).json() == [model]
    path = write_model(tmp_path, "b.onnx", 0.6, metadata=NAMES)
    refused = client.post(MODELS + "/import", json={"path": str(path)}, params={"project_id": "gone"})
    assert (refused.status_code, refused.json()["code"]) == (404, "project_not_found")
    assert client.get(MODELS).json()["total"] == 1


def test_implicit_graph_maps_the_model_classes_or_is_refused(
    app: FastAPI, client: TestClient, tmp_path: Path
) -> None:
    """GET implicit-graph gives the canonical Input → Detect → Output document, or a refusal code."""
    project_id = seed_project(app, "A")
    model = import_model(client, tmp_path, "a.onnx", 0.5, project_id=project_id)
    url = project_url(project_id, model["id"], "implicit-graph")
    assert client.get(url).json()["code"] == "predict_no_class_match"
    catalog = {"classes": [{"name": "Person"}]}
    classes = client.put(f"/api/v1/projects/{project_id}/classes", json=catalog).json()
    body = client.get(url).json()
    nodes = {node["id"]: node for node in body["document"]["nodes"]}
    assert [node["block"] for node in nodes.values()] == ["input@1", "detect@1", "output@1"]
    assert nodes["detect"]["params"]["model_id"] == model["id"]
    assert nodes["detect"]["class_set"] == [classes[0]["id"], None]
    assert body["dropped_classes"] == ["car"]
    assert len(body["content_hash"]) == 64
    unlinked = import_model(client, tmp_path, "b.onnx", 0.6)
    refused = client.get(project_url(project_id, unlinked["id"], "implicit-graph"))
    assert (refused.status_code, refused.json()["code"]) == (422, "predict_no_model")
