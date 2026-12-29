"""Tests for vision_workflow_builder.web.api.trash."""

from fastapi.testclient import TestClient

PROJECTS = "/api/v1/projects"
TRASH = "/api/v1/trash"


def test_list_and_empty_the_trash(client: TestClient) -> None:
    """The trash lists moved projects with their size and sums them up; emptying deletes them for good."""
    kept = client.post(PROJECTS, json={"name": "Kept"}).json()["id"]
    gone = client.post(PROJECTS, json={"name": "Gone"}).json()["id"]
    client.post(f"{PROJECTS}/{gone}/trash")
    page = client.get(TRASH, params={"limit": 10}).json()
    assert [(item["id"], item["name"], item["bytes"]) for item in page["items"]] == [(gone, "Gone", 0)]
    assert client.get(f"{TRASH}/summary").json() == {"projects": 1, "bytes": 0}
    assert client.post(f"{TRASH}/empty").status_code == 204
    assert client.get(TRASH).json()["items"] == []
    assert client.get(f"{TRASH}/summary").json() == {"projects": 0, "bytes": 0}
    assert client.get(f"{PROJECTS}/{gone}").status_code == 404
    assert client.get(f"{PROJECTS}/{kept}").status_code == 200
