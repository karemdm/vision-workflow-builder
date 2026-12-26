"""Tests for vision_workflow_builder.web.api.activities, end to end with real debug workers."""

import json
import os
import threading
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from vision_workflow_builder.activities.kinds import DEBUG_SLEEP_KIND
from vision_workflow_builder.activities.runner import ActivityRunner
from vision_workflow_builder.core.config import Settings
from vision_workflow_builder.web.app import create_app
from vision_workflow_builder.web.broker import Event, EventBroker

WAIT_SECONDS = 30.0
BASE = "/api/v1/activities"
LONG_RUN = {"steps": 2000, "delay": 0.05}


@pytest.fixture(autouse=True)
def no_subprocess_coverage(monkeypatch: pytest.MonkeyPatch) -> None:
    """Keep pytest-cov out of the real workers (workers are excluded from coverage).

    Args:
        monkeypatch: Pytest helper to change the environment.
    """
    for name in list(os.environ):
        if name.startswith("COV_CORE_"):
            monkeypatch.delenv(name)


class Changes:
    """Wakes the tests whenever the app publishes an event (every state change is published)."""

    def __init__(self, broker: EventBroker) -> None:
        """Wrap the publishing of a broker.

        Args:
            broker: Broker whose ``publish`` is wrapped.
        """
        self.condition = threading.Condition()
        self._publish = broker.publish
        broker.publish = self.publish  # type: ignore[method-assign]

    def publish(self, event_type: str, data: dict[str, Any], activity_id: str | None = None) -> Event | None:
        """Publish through the broker, then wake the waiters.

        Args:
            event_type: Event type.
            data: Payload.
            activity_id: Activity.

        Returns:
            What the broker returns.
        """
        event = self._publish(event_type, data, activity_id)
        with self.condition:
            self.condition.notify_all()
        return event


def make_app(workspace: Path) -> FastAPI:
    """Create an app that runs activities in a workspace.

    Args:
        workspace: Workspace folder.

    Returns:
        The app (its runtime starts with the client).
    """
    app = create_app(Settings(workspace_dir=workspace), runtime=True)
    app.state.changes = Changes(app.state.events)
    return app


def runner_of(app: FastAPI) -> ActivityRunner:
    """Return the runner of a started app.

    Args:
        app: Started app.

    Returns:
        The runner.
    """
    runner: ActivityRunner = app.state.runtime.runner
    return runner


def wait_until(
    client: TestClient, activity_id: str, check: Callable[[dict[str, Any]], bool]
) -> dict[str, Any]:
    """Wait for published events until an activity satisfies a condition.

    Args:
        client: Test client of an app made by ``make_app``.
        activity_id: Activity.
        check: Condition on the response body.

    Returns:
        The body that satisfied it.
    """
    changes: Changes = client.app.state.changes  # type: ignore[attr-defined]

    def current() -> dict[str, Any]:
        body: dict[str, Any] = client.get(f"{BASE}/{activity_id}").json()
        return body

    with changes.condition:
        changes.condition.wait_for(lambda: check(current()), WAIT_SECONDS)
    body = current()
    assert check(body), body
    return body


def sse_events(app: FastAPI, client: TestClient) -> list[tuple[str, dict[str, Any]]]:
    """Close the broker and read every event through the SSE endpoint.

    Args:
        app: App whose broker is closed.
        client: Test client.

    Returns:
        Event types and payloads, in order.
    """
    app.state.events.close()
    response = client.get("/api/v1/events", headers={"Last-Event-ID": "0"})
    assert response.headers["content-type"].startswith("text/event-stream")
    events: list[tuple[str, dict[str, Any]]] = []
    for frame in response.text.split("\n\n"):
        lines = dict(line.split(": ", 1) for line in frame.splitlines() if ": " in line)
        if "event" in lines:
            events.append((lines["event"], json.loads(lines.get("data", "{}"))))
    return events


def test_submit_progress_on_sse_then_done(tmp_path: Path) -> None:
    """A debug activity runs to done; its lifecycle and progress reach the SSE stream."""
    app = make_app(tmp_path)
    with TestClient(app, base_url="http://localhost") as client:
        activity = runner_of(app).submit(DEBUG_SLEEP_KIND, {"steps": 4, "delay": 0.01}, project_id="p1")
        done = wait_until(client, activity.id, lambda body: body["status"] == "done")
        assert done["result"] == {"steps": 4} and done["progress"] == 1.0
        events = [
            (kind, data) for kind, data in sse_events(app, client) if data["activity_id"] == activity.id
        ]
    kinds = [kind for kind, _ in events]
    assert kinds[:3] == ["activity.created", "activity.queued", "activity.started"]
    assert "activity.progress" in kinds and kinds[-1] == "activity.done"
    progress = [data["data"]["progress"] for kind, data in events if kind == "activity.progress"]
    assert progress[-1] == 1.0


def test_cancel_running_activity(tmp_path: Path) -> None:
    """Cancelling a running activity flags it, then it ends cancelled."""
    app = make_app(tmp_path)
    with TestClient(app, base_url="http://localhost") as client:
        activity = runner_of(app).submit(DEBUG_SLEEP_KIND, LONG_RUN)
        wait_until(client, activity.id, lambda body: body["status"] == "running")
        flagged = client.post(f"{BASE}/{activity.id}/cancel")
        assert flagged.status_code == 200 and flagged.json()["cancel_requested"] is True
        wait_until(client, activity.id, lambda body: body["status"] == "cancelled")
        again = client.post(f"{BASE}/{activity.id}/cancel")
        assert again.status_code == 409 and again.json()["code"] == "activity_invalid_transition"
        assert again.json()["params"] == {"activity_id": activity.id}


def test_restart_interrupts_then_resume_and_discard(tmp_path: Path) -> None:
    """Running activities become interrupted across a restart; they can be resumed or discarded."""
    first_app = make_app(tmp_path)
    with TestClient(first_app, base_url="http://localhost") as client:
        runner = runner_of(first_app)
        kept = runner.submit(DEBUG_SLEEP_KIND, LONG_RUN)
        dropped = runner.submit(DEBUG_SLEEP_KIND, LONG_RUN)
        for activity in (kept, dropped):
            wait_until(client, activity.id, lambda body: body["status"] == "running")
    second_app = make_app(tmp_path)
    with TestClient(second_app, base_url="http://localhost") as client:
        listed = client.get(BASE, params={"status": "interrupted"}).json()
        assert {item["id"] for item in listed["items"]} == {kept.id, dropped.id}
        discarded = client.post(f"{BASE}/{dropped.id}/discard")
        assert discarded.status_code == 200 and discarded.json()["status"] == "cancelled"
        resumed = client.post(f"{BASE}/{kept.id}/resume")
        assert resumed.status_code == 200
        wait_until(client, kept.id, lambda body: body["status"] == "running")
        client.post(f"{BASE}/{kept.id}/cancel")
        wait_until(client, kept.id, lambda body: body["status"] == "cancelled")
        assert client.post(f"{BASE}/{kept.id}/resume").json()["code"] == "activity_invalid_transition"


def test_list_pagination_filters_and_move(tmp_path: Path) -> None:
    """Lists paginate with a cursor and filter; moves reorder waiting activities in their queue."""
    app = make_app(tmp_path)
    with TestClient(app, base_url="http://localhost") as client:
        runner = runner_of(app)
        runner.stop()
        submitted = [runner.submit(DEBUG_SLEEP_KIND, project_id="p" if n else None) for n in range(3)]
        page = client.get(BASE, params={"limit": 2}).json()
        assert len(page["items"]) == 2 and page["total"] == 3 and page["next_cursor"]
        rest = client.get(BASE, params={"limit": 2, "cursor": page["next_cursor"]}).json()
        assert rest["next_cursor"] is None and len(rest["items"]) == 1
        by_project = client.get(BASE, params={"project_id": "p", "queue": "light"}).json()
        assert by_project["total"] == 2
        assert client.get(BASE, params={"kind": ["debug.sleep", "x"]}).json()["total"] == 3
        assert client.get(BASE, params={"kind": "workflow.run"}).json()["total"] == 0
        moved = client.patch(f"{BASE}/{submitted[2].id}/position", json={"position": 0})
        assert moved.status_code == 200
        waiting = client.get(BASE, params={"status": ["waiting"], "sort": "position", "order": "asc"}).json()[
            "items"
        ]
        assert next(item["id"] for item in waiting) == submitted[2].id
        cross = client.patch(f"{BASE}/{submitted[0].id}/position", json={"position": 0, "queue": "cpu"})
        assert cross.status_code == 409 and cross.json()["code"] == "activity_cross_queue_move"
        extra = client.patch(f"{BASE}/{submitted[0].id}/position", json={"position": 0, "x": 1})
        assert extra.status_code == 422
        assert client.get(f"{BASE}/missing").status_code == 404
        bad_cursor = client.get(BASE, params={"cursor": "%%%"})
        assert bad_cursor.status_code == 400 and bad_cursor.json()["code"] == "invalid_cursor"
        assert client.get(BASE, params={"sort": "kind"}).status_code == 422


def test_endpoints_answer_unavailable_without_runtime() -> None:
    """An app created without the runtime answers 503 on activity endpoints."""
    client = TestClient(create_app(Settings()), base_url="http://localhost")
    response = client.get(BASE)
    assert response.status_code == 503 and response.json()["code"] == "service_unavailable"
    assert client.post(f"{BASE}/x/cancel").status_code == 503
