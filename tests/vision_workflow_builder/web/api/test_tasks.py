"""Tests for vision_workflow_builder.web.api.tasks."""

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from tests.vision_workflow_builder.web.api.conftest import seed_project, seed_task

PROJECTS = "/api/v1/projects"
TASKS = "/api/v1/tasks"
JOBS = "/api/v1/jobs"


def test_task_listing_get_and_pagination(app: FastAPI, client: TestClient) -> None:
    """Tasks of a project are paged and readable by id; other projects' tasks are not mixed in."""
    pid = seed_project(app, "p")
    other = seed_project(app, "q")
    created = [seed_task(app, pid, name).task for name in ("b", "a", "c")]
    seed_task(app, other, "foreign")
    page = client.get(f"{PROJECTS}/{pid}/tasks", params={"limit": 2, "sort": "name", "order": "asc"}).json()
    assert [item["name"] for item in page["items"]] == ["a", "b"] and page["total"] == 3
    rest = client.get(
        f"{PROJECTS}/{pid}/tasks",
        params={"limit": 2, "sort": "name", "order": "asc", "cursor": page["next_cursor"]},
    ).json()
    assert [item["name"] for item in rest["items"]] == ["c"] and rest["next_cursor"] is None
    body = client.get(f"{TASKS}/{created[0].id}").json()
    assert body["name"] == "b" and body["source_kind"] == "folder" and body["item_count"] == 5
    assert body["project_id"] == pid


def test_items_pagination_order_and_job_filter(app: FastAPI, client: TestClient) -> None:
    """Items come by position, can be reversed and limited to one job."""
    pid = seed_project(app, "p")
    made = seed_task(app, pid, items=5, job_size=2)
    task_id, jobs = made.task.id, made.jobs
    page = client.get(f"{TASKS}/{task_id}/items", params={"limit": 2}).json()
    assert [item["position"] for item in page["items"]] == [0, 1] and page["total"] == 5
    last = client.get(f"{TASKS}/{task_id}/items", params={"order": "desc", "limit": 1}).json()
    assert last["items"][0]["position"] == 4
    second = client.get(f"{TASKS}/{task_id}/items", params={"job_id": jobs[1].id}).json()
    assert [item["position"] for item in second["items"]] == [2, 3]
    foreign = seed_task(app, pid, "other").jobs[0].id
    response = client.get(f"{TASKS}/{task_id}/items", params={"job_id": foreign})
    assert response.status_code == 404 and response.json()["code"] == "job_not_found"


def test_jobs_listing_filters_and_assignee(app: FastAPI, client: TestClient) -> None:
    """Jobs are listed with filters; assigning updates the filter results."""
    pid = seed_project(app, "p")
    made = seed_task(app, pid, items=5, job_size=2)
    task_id, jobs = made.task.id, made.jobs
    listed = client.get(f"{TASKS}/{task_id}/jobs").json()
    assert [job["sequence"] for job in listed["items"]] == [0, 1, 2] and listed["items"][0][
        "stage"
    ] == "annotation"
    assigned = client.patch(f"{JOBS}/{jobs[0].id}", json={"assignee": "ana"})
    assert assigned.status_code == 200 and assigned.json()["assignee"] == "ana"
    mine = client.get(f"{TASKS}/{task_id}/jobs", params={"assignee": "ana"}).json()
    assert [job["id"] for job in mine["items"]] == [jobs[0].id]
    free = client.get(f"{TASKS}/{task_id}/jobs", params={"unassigned": True, "order": "desc"}).json()
    assert [job["sequence"] for job in free["items"]] == [2, 1]
    cleared = client.patch(f"{JOBS}/{jobs[0].id}", json={"assignee": None}).json()
    assert cleared["assignee"] is None
    new = client.get(
        f"{TASKS}/{task_id}/jobs", params={"stage": "annotation", "state": "new", "limit": 1}
    ).json()
    assert new["total"] == 3 and new["next_cursor"]
    none = client.get(f"{TASKS}/{task_id}/jobs", params={"state": "completed"}).json()
    assert none["items"] == [] and none["total"] == 0


def test_job_actions_walk_the_workflow(app: FastAPI, client: TestClient) -> None:
    """A job goes through annotation, validation and rejection with comments."""
    pid = seed_project(app, "p")
    job_id = seed_task(app, pid, items=1).jobs[0].id
    url = f"{JOBS}/{job_id}/actions"
    assert client.post(url, json={"action": "start"}).json()["state"] == "in_progress"
    finished = client.post(url, json={"action": "finish"}).json()
    assert (finished["stage"], finished["state"]) == ("validation", "new")
    no_comment = client.post(url, json={"action": "start"})
    assert no_comment.status_code == 200
    refused = client.post(url, json={"action": "reject"})
    assert refused.status_code == 422 and refused.json()["params"] == {"field": "comment"}
    rejected = client.post(url, json={"action": "reject", "comment": "blurry"}).json()
    assert rejected["state"] == "rejected" and rejected["comments"][0]["text"] == "blurry"
    assert client.get(f"{JOBS}/{job_id}").json() == rejected


def test_invalid_transition_and_bad_action(app: FastAPI, client: TestClient) -> None:
    """Actions that do not fit the state are 409; unknown actions and fields are 422."""
    job_id = seed_task(app, seed_project(app, "p"), items=1).jobs[0].id
    url = f"{JOBS}/{job_id}/actions"
    response = client.post(url, json={"action": "accept"})
    assert response.status_code == 409 and response.json()["code"] == "job_invalid_transition"
    assert client.post(url, json={"action": "explode"}).status_code == 422
    assert client.post(url, json={"action": "start", "x": 1}).status_code == 422
    assert client.post(url, json={"action": "start", "comment": "x" * 100_000}).status_code == 422
    assert client.patch(f"{JOBS}/{job_id}", json={"assignee": "x" * 100_000}).status_code == 422
    too_long = client.patch(f"{JOBS}/{job_id}", json={"assignee": "x" * 500})
    assert too_long.status_code == 422 and too_long.json()["code"] == "validation_error"


def test_archived_project_freezes_jobs_but_not_reads(app: FastAPI, client: TestClient) -> None:
    """Job changes are refused with 409 while the project is archived; reads still work."""
    pid = seed_project(app, "p")
    made = seed_task(app, pid)
    job_id = made.jobs[0].id
    client.post(f"{PROJECTS}/{pid}/archive")
    start = client.post(f"{JOBS}/{job_id}/actions", json={"action": "start"})
    assert start.status_code == 409 and start.json()["code"] == "project_archived"
    assign = client.patch(f"{JOBS}/{job_id}", json={"assignee": "ana"})
    assert assign.status_code == 409
    assert client.get(f"{PROJECTS}/{pid}/tasks").json()["total"] == 1
    assert client.get(f"{TASKS}/{made.task.id}/items").status_code == 200
    assert client.get(f"{JOBS}/{job_id}").status_code == 200


@pytest.mark.parametrize(
    ("method", "path", "code"),
    [
        ("get", f"{PROJECTS}/nope/tasks", "project_not_found"),
        ("get", f"{TASKS}/nope", "task_not_found"),
        ("get", f"{TASKS}/nope/items", "task_not_found"),
        ("get", f"{TASKS}/nope/jobs", "task_not_found"),
        ("get", f"{JOBS}/nope", "job_not_found"),
        ("post", f"{JOBS}/nope/actions", "job_not_found"),
        ("patch", f"{JOBS}/nope", "job_not_found"),
    ],
)
def test_unknown_ids_are_404(client: TestClient, method: str, path: str, code: str) -> None:
    """Unknown project, task and job ids answer 404 with the matching code."""
    body = {"action": "start"} if path.endswith("actions") else {"assignee": "a"}
    response = client.request(method, path, **({"json": body} if method != "get" else {}))
    assert response.status_code == 404 and response.json()["code"] == code


@pytest.mark.parametrize(
    "path",
    ["/items", "/jobs"],
)
def test_task_lists_reject_bad_pages(app: FastAPI, client: TestClient, path: str) -> None:
    """Bad cursors and limits on task sub-lists answer the envelope."""
    task_id = seed_task(app, seed_project(app, "p")).task.id
    bad = client.get(f"{TASKS}/{task_id}{path}", params={"cursor": "garbage!"})
    assert bad.status_code == 400 and bad.json()["code"] == "invalid_cursor"
    assert client.get(f"{TASKS}/{task_id}{path}", params={"limit": 501}).status_code == 422


def test_task_and_job_lists_reject_bad_sort(app: FastAPI, client: TestClient) -> None:
    """Sort keys outside the whitelist are 422."""
    pid = seed_project(app, "p")
    task_id = seed_task(app, pid).task.id
    assert client.get(f"{PROJECTS}/{pid}/tasks", params={"sort": "item_count"}).status_code == 422
    assert client.get(f"{TASKS}/{task_id}/jobs", params={"sort": "assignee"}).status_code == 422
    assert client.get(f"{TASKS}/{task_id}/jobs", params={"stage": "nope"}).status_code == 422


def test_task_responses_carry_job_counts_from_one_aggregate_query(app: FastAPI, client: TestClient) -> None:
    """List and detail report job totals and accepted jobs; a task without jobs counts zero."""
    pid = seed_project(app, "p")
    made = seed_task(app, pid, "a", items=5, job_size=2)
    seed_task(app, pid, "b", items=1, job_size=2)
    url = f"{JOBS}/{made.jobs[0].id}/actions"
    for action in ("start", "finish", "start", "accept"):
        assert client.post(url, json={"action": action}).status_code == 200
    by_name = {item["name"]: item for item in client.get(f"{PROJECTS}/{pid}/tasks").json()["items"]}
    assert (by_name["a"]["job_count"], by_name["a"]["jobs_accepted"]) == (3, 1)
    assert (by_name["b"]["job_count"], by_name["b"]["jobs_accepted"]) == (1, 0)
    detail = client.get(f"{TASKS}/{made.task.id}").json()
    assert (detail["job_count"], detail["jobs_accepted"]) == (3, 1)
