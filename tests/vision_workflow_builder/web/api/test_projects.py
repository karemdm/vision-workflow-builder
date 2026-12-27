"""Tests for vision_workflow_builder.web.api.projects."""

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from tests.vision_workflow_builder.web.api.conftest import seed_task

from vision_workflow_builder.core.config import Settings
from vision_workflow_builder.web.app import create_app

BASE = "/api/v1/projects"


def create(client: TestClient, name: str, **fields: object) -> dict[str, object]:
    """Create a project through the API.

    Args:
        client: Test client.
        name: Project name.
        **fields: Further body fields, such as ``description``.

    Returns:
        The response body.
    """
    response = client.post(BASE, json={"name": name, **fields})
    assert response.status_code == 201, response.text
    body: dict[str, object] = response.json()
    return body


def test_create_get_rename_archive_cycle(client: TestClient) -> None:
    """A project can be created, read, renamed, archived and restored."""
    project = create(client, "  Cars  ")
    pid = project["id"]
    assert project["name"] == "Cars" and project["archived"] is False
    assert client.get(f"{BASE}/{pid}").json() == project
    renamed = client.patch(f"{BASE}/{pid}", json={"name": "Trucks"})
    assert renamed.status_code == 200 and renamed.json()["name"] == "Trucks"
    archived = client.post(f"{BASE}/{pid}/archive")
    assert archived.json()["archived"] is True
    assert client.post(f"{BASE}/{pid}/archive").json()["archived"] is True
    blocked = client.patch(f"{BASE}/{pid}", json={"name": "Again"})
    assert blocked.status_code == 409
    assert blocked.json() == {
        "code": "project_archived",
        "detail": f"project {pid} is archived",
        "params": {"project_id": pid},
    }
    restored = client.post(f"{BASE}/{pid}/unarchive")
    assert restored.json()["archived"] is False


def test_unarchive_conflicts_with_taken_name(client: TestClient) -> None:
    """Restoring a project whose name an active project took meanwhile is refused."""
    first = create(client, "Same")
    client.post(f"{BASE}/{first['id']}/archive")
    create(client, "same")
    response = client.post(f"{BASE}/{first['id']}/unarchive")
    assert response.status_code == 409 and response.json()["code"] == "project_name_taken"


@pytest.mark.parametrize(
    ("body", "status", "code"),
    [
        ({"name": "   "}, 422, "validation_error"),
        ({"name": "x" * 201}, 422, "validation_error"),
        ({"name": "x" * 5_000_000}, 422, "validation_error"),
        ({"name": 5}, 422, "validation_error"),
        ({}, 422, "validation_error"),
        ({"name": "ok", "extra": 1}, 422, "validation_error"),
    ],
)
def test_create_rejects_bad_bodies(
    client: TestClient, body: dict[str, object], status: int, code: str
) -> None:
    """Invalid names and unknown fields answer the 422 envelope."""
    response = client.post(BASE, json=body)
    assert response.status_code == status and response.json()["code"] == code
    assert set(response.json()) == {"code", "detail", "params"}


def test_duplicate_name_is_a_conflict(client: TestClient) -> None:
    """A name used by an active project (ignoring case) is a 409 with params."""
    create(client, "Dup")
    response = client.post(BASE, json={"name": "DUP"})
    assert response.status_code == 409
    assert response.json()["code"] == "project_name_taken" and response.json()["params"] == {"name": "DUP"}


@pytest.mark.parametrize(
    ("method", "suffix"),
    [("get", ""), ("patch", ""), ("post", "/archive"), ("post", "/unarchive"), ("get", "/classes")],
)
def test_unknown_project_is_404(client: TestClient, method: str, suffix: str) -> None:
    """Every project route answers 404 for an unknown id."""
    kwargs = {"json": {"name": "n"}} if method == "patch" else {}
    response = client.request(method, f"{BASE}/nope{suffix}", **kwargs)
    assert response.status_code == 404
    assert response.json()["code"] == "project_not_found" and response.json()["params"] == {
        "project_id": "nope"
    }


def test_list_pagination_filters_and_sort(client: TestClient) -> None:
    """Pages follow the cursor; archived projects are hidden unless asked for."""
    ids = [create(client, name)["id"] for name in ("b", "a", "c")]
    client.post(f"{BASE}/{ids[2]}/archive")
    page = client.get(BASE, params={"limit": 1, "sort": "name", "order": "asc"}).json()
    assert [item["name"] for item in page["items"]] == ["a"] and page["total"] == 2 and page["next_cursor"]
    rest = client.get(
        BASE, params={"limit": 1, "sort": "name", "order": "asc", "cursor": page["next_cursor"]}
    ).json()
    assert [item["name"] for item in rest["items"]] == ["b"] and rest["next_cursor"] is None
    everything = client.get(BASE, params={"include_archived": True, "sort": "name", "order": "desc"}).json()
    assert [item["name"] for item in everything["items"]] == ["c", "b", "a"]
    assert everything["total_is_estimate"] is False


def test_list_summary_search_state_and_counts(client: TestClient, app: FastAPI) -> None:
    """Each row carries counts, the pipeline word and bytes; q and state narrow the list."""
    cars = create(client, "Street cars", description="night")["id"]
    old = create(client, "Old")["id"]
    client.post(f"{BASE}/{old}/archive")
    seed_task(app, cars, items=5)
    row = client.get(BASE, params={"q": "NIGHT"}).json()["items"][0]
    assert row["id"] == cars and row["counts"] == {"tasks": 1, "items": 5, "classes": 0}
    assert (row["pipeline_state"], row["running_blocks"], row["bytes"], row["labeled_share"]) == (
        "empty",
        0,
        0,
        None,
    )
    archived = client.get(BASE, params={"state": "archived"}).json()
    assert [item["id"] for item in archived["items"]] == [old] and archived["total"] == 1
    assert client.get(BASE, params={"state": "all"}).json()["total"] == 2
    assert client.get(BASE, params={"state": "failed"}).json()["items"] == []
    assert client.get(BASE, params={"q": "zzz"}).json()["items"] == []


@pytest.mark.parametrize(
    ("params", "status", "code"),
    [
        ({"cursor": "%%%"}, 400, "invalid_cursor"),
        ({"state": "sleeping"}, 422, "validation_error"),
        ({"q": "x" * 201}, 422, "validation_error"),
        ({"limit": 0}, 422, "validation_error"),
        ({"limit": 100000}, 422, "validation_error"),
        ({"sort": "id"}, 422, "validation_error"),
        ({"order": "sideways"}, 422, "validation_error"),
    ],
)
def test_list_rejects_abuse(client: TestClient, params: dict[str, object], status: int, code: str) -> None:
    """Bad cursors, limits and sort keys answer the envelope."""
    response = client.get(BASE, params=params)
    assert response.status_code == status and response.json()["code"] == code


def test_cursor_of_another_sort_is_refused(client: TestClient) -> None:
    """A cursor made for one sort key cannot be replayed with another."""
    for name in ("a", "b"):
        create(client, name)
    page = client.get(BASE, params={"limit": 1, "sort": "name"}).json()
    response = client.get(BASE, params={"limit": 1, "sort": "created_at", "cursor": page["next_cursor"]})
    assert response.status_code == 400 and response.json()["code"] == "invalid_cursor"


def test_class_catalog_round_trip(client: TestClient) -> None:
    """The catalog is replaced as a whole; dropped classes are archived and listed on request."""
    pid = create(client, "Classes")["id"]
    first = client.put(
        f"{BASE}/{pid}/classes", json={"classes": [{"name": "car", "color": "#f00"}, {"name": "bus"}]}
    )
    assert first.status_code == 200
    car, bus = first.json()
    assert [car["position"], bus["position"], bus["color"]] == [0, 1, None]
    second = client.put(
        f"{BASE}/{pid}/classes", json={"classes": [{"name": "Truck"}, {"id": car["id"], "name": "car"}]}
    )
    assert [item["name"] for item in second.json()] == ["Truck", "car"]
    active = client.get(f"{BASE}/{pid}/classes").json()
    assert [item["name"] for item in active] == ["Truck", "car"]
    full = client.get(f"{BASE}/{pid}/classes", params={"include_archived": True}).json()
    assert [(item["name"], item["archived"]) for item in full] == [
        ("Truck", False),
        ("car", False),
        ("bus", True),
    ]


@pytest.mark.parametrize(
    ("classes", "status", "code"),
    [
        ([{"name": "a"}, {"name": "A"}], 409, "class_name_taken"),
        ([{"name": ""}], 422, "validation_error"),
        ([{"name": "a", "color": "x" * 17}], 422, "validation_error"),
        ([{"id": "ghost", "name": "a"}], 404, "class_not_found"),
        ([{"name": "a", "unknown": 1}], 422, "validation_error"),
        ([{"name": "x" * 100_000}], 422, "validation_error"),
        ([{"name": f"c{n}"} for n in range(1001)], 422, "validation_error"),
    ],
)
def test_class_catalog_errors(
    client: TestClient, classes: list[dict[str, object]], status: int, code: str
) -> None:
    """Invalid catalogs answer the envelope with the matching status."""
    pid = create(client, "Bad")["id"]
    response = client.put(f"{BASE}/{pid}/classes", json={"classes": classes})
    assert response.status_code == status and response.json()["code"] == code


def test_classes_of_archived_project_are_read_only(client: TestClient) -> None:
    """An archived project keeps its catalog readable but refuses edits."""
    pid = create(client, "Frozen")["id"]
    client.put(f"{BASE}/{pid}/classes", json={"classes": [{"name": "a"}]})
    client.post(f"{BASE}/{pid}/archive")
    assert len(client.get(f"{BASE}/{pid}/classes").json()) == 1
    response = client.put(f"{BASE}/{pid}/classes", json={"classes": []})
    assert response.status_code == 409 and response.json()["code"] == "project_archived"


def test_endpoints_answer_unavailable_without_runtime() -> None:
    """An app created without the runtime answers 503 on project endpoints."""
    client = TestClient(create_app(Settings()), base_url="http://localhost")
    response = client.get(BASE)
    assert response.status_code == 503 and response.json()["code"] == "service_unavailable"
    assert response.json()["params"] == {"service": "activities"}


def test_description_is_returned_by_create_patch_and_list(client: TestClient) -> None:
    """The description is saved on create, kept by a rename, changed or cleared by patch and listed."""
    project = create(client, "Cars", description="  Street scenes ")
    pid = project["id"]
    assert project["description"] == "Street scenes" and create(client, "Plain")["description"] is None
    assert client.patch(f"{BASE}/{pid}", json={"name": "Trucks"}).json()["description"] == "Street scenes"
    assert client.patch(f"{BASE}/{pid}", json={"description": "Night"}).json()["description"] == "Night"
    listed = client.get(BASE, params={"sort": "name", "order": "asc"}).json()["items"]
    assert [(item["name"], item["description"]) for item in listed] == [("Plain", None), ("Trucks", "Night")]
    assert client.patch(f"{BASE}/{pid}", json={"description": None}).json()["description"] is None
    too_long = client.patch(f"{BASE}/{pid}", json={"description": "x" * 2001})
    assert too_long.status_code == 422 and too_long.json()["code"] == "validation_error"


def test_trash_steps_from_impact_to_delete_for_good(client: TestClient) -> None:
    """Impact, Move to trash, a restore clash with its suggestion, then delete for good."""
    pid = create(client, "Street scenes")["id"]
    impact = client.get(f"{BASE}/{pid}/delete-impact")
    assert impact.json() == {"tasks": 0, "items": 0, "runs": 0, "bytes": 0, "active_activities": 0}
    early = client.delete(f"{BASE}/{pid}")
    assert (early.status_code, early.json()["code"]) == (409, "project_not_in_trash")
    assert client.post(f"{BASE}/{pid}/trash").json()["id"] == pid
    create(client, "Street scenes")
    clash = client.post(f"{BASE}/{pid}/restore")
    assert clash.status_code == 409
    assert clash.json()["params"] == {"name": "Street scenes", "suggestion": "Street scenes (2)"}
    restored = client.post(f"{BASE}/{pid}/restore", json={"name": "Street scenes (2)"})
    assert restored.json()["name"] == "Street scenes (2)"
    client.post(f"{BASE}/{pid}/trash")
    assert client.delete(f"{BASE}/{pid}").status_code == 204
    assert client.get(f"{BASE}/{pid}").json()["code"] == "project_not_found"
