"""Tests for vision_workflow_builder.web.app."""

import logging
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi import APIRouter
from fastapi.routing import APIRoute
from fastapi.testclient import TestClient

from vision_workflow_builder.activities.errors import ActivityErrorCode
from vision_workflow_builder.core.config import Settings
from vision_workflow_builder.core.errors import ERROR_STATUS, AppError
from vision_workflow_builder.storage.writer import WriterClosedError
from vision_workflow_builder.web.app import create_app
from vision_workflow_builder.web.routers import API_ROUTERS
from vision_workflow_builder.web.schemas import StrictModel

probe = APIRouter()


class ProbeBody(StrictModel):
    """Body of the probe route."""

    name: str


@probe.get("/probe/app-error")
async def raise_app_error() -> None:
    """Raise a conflict error.

    Raises:
        AppError: Always.
    """
    raise AppError("label_conflict", {"revision": 4}, "Stale revision")


@probe.get("/probe/unknown-code")
async def raise_unknown_code() -> None:
    """Raise an error with an unmapped code.

    Raises:
        AppError: Always.
    """
    raise AppError("brand_new")


@probe.get("/probe/crash")
async def crash() -> None:
    """Raise an unexpected exception.

    Raises:
        RuntimeError: Always.
    """
    raise RuntimeError("secret internals")


@probe.get("/probe/writer-closed")
async def raise_writer_closed() -> None:
    """Raise the error of a writer that is shut down.

    Raises:
        WriterClosedError: Always.
    """
    raise WriterClosedError("the writer is not running")


@probe.post("/probe/body")
async def post_body(body: ProbeBody) -> ProbeBody:
    """Echo a body.

    Args:
        body: Request body.

    Returns:
        The same body.
    """
    return body


@pytest.fixture
def client(tmp_path: Path) -> TestClient:
    """Create a client for an app with probe routes.

    Args:
        tmp_path: Temporary folder used as an empty frontend.

    Returns:
        The client; server exceptions become responses.
    """
    app = create_app(Settings(), tmp_path, [probe])
    return TestClient(app, base_url="http://localhost", raise_server_exceptions=False)


def test_app_error_envelope(client: TestClient) -> None:
    """AppError becomes {code, detail, params} with the mapped status."""
    response = client.get("/probe/app-error")
    assert response.status_code == 409
    assert response.json() == {
        "code": "label_conflict",
        "detail": "Stale revision",
        "params": {"revision": 4},
    }


def test_unknown_code_is_500(client: TestClient) -> None:
    """Unmapped codes answer 500 and keep their code."""
    response = client.get("/probe/unknown-code")
    assert response.status_code == 500
    assert response.json()["code"] == "brand_new"


def test_closed_writer_is_503_with_the_envelope(client: TestClient) -> None:
    """A request that reaches the writer during shutdown answers 503 service_unavailable."""
    response = client.get("/probe/writer-closed")
    assert response.status_code == 503
    body = response.json()
    assert body["code"] == "service_unavailable" and body["params"] == {} and body["detail"]


def test_unexpected_error_hides_internals(client: TestClient) -> None:
    """Unexpected exceptions answer a generic 500."""
    response = client.get("/probe/crash")
    assert response.status_code == 500
    assert response.json()["code"] == "internal_error"
    assert "secret" not in response.text


def test_unknown_fields_and_bad_types_are_422(client: TestClient) -> None:
    """Bodies with unknown fields or wrong types are rejected with the envelope."""
    assert client.post("/probe/body", json={"name": "a"}).json() == {"name": "a"}
    for payload in ({"name": "a", "extra": 1}, {"name": 5}):
        response = client.post("/probe/body", json=payload)
        assert response.status_code == 422
        body = response.json()
        assert body["code"] == "validation_error"
        assert body["params"]["errors"][0]["loc"]


def test_framework_errors_use_envelope(client: TestClient) -> None:
    """405 from the framework uses the envelope with its status."""
    response = client.post("/api/v1/health")
    assert response.status_code == 405
    assert response.json()["code"] == "method_not_allowed"


def test_cloud_workspace_logs_warning(caplog: pytest.LogCaptureFixture) -> None:
    """Creating the app warns when the workspace is in a synced folder."""
    with caplog.at_level(logging.WARNING, logger="vision_workflow_builder.web.app"):
        create_app(Settings(workspace_dir=Path("/home/u/OneDrive/ws")))
    assert "OneDrive" in caplog.text


def test_lifespan_closes_broker() -> None:
    """Shutting the app down closes the event broker."""
    app = create_app(Settings())
    with TestClient(app, base_url="http://localhost"):
        assert app.state.events.closed is False
    assert app.state.events.closed is True


def test_every_activity_error_code_has_a_status() -> None:
    """Each activity error code is in the status table, so none answers a bare 500 by accident."""
    unmapped = [code for code in ActivityErrorCode if code not in ERROR_STATUS]
    assert unmapped == []


def test_lifespan_starts_and_stops_the_runtime() -> None:
    """A runtime given to the app starts with the server and stops before the broker closes."""
    calls: list[str] = []
    runtime = SimpleNamespace(start=lambda: calls.append("start"), stop=lambda: calls.append("stop"))
    app = create_app(Settings(), runtime=runtime)  # type: ignore[arg-type]
    with TestClient(app, base_url="http://localhost"):
        assert calls == ["start"]
    assert calls == ["start", "stop"] and app.state.events.closed


def test_factory_mounts_every_listed_router() -> None:
    """Each documented route of the router list is served by the application."""
    served = create_app(Settings()).openapi()["paths"]
    listed = {
        (route.path, method.lower())
        for router in API_ROUTERS
        for route in router.routes
        if isinstance(route, APIRoute) and route.include_in_schema
        for method in route.methods
    }
    assert listed and all(method in served.get(path, {}) for path, method in listed)
