"""Tests for vision_workflow_builder.web.guard."""

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from vision_workflow_builder.core.config import Settings
from vision_workflow_builder.web.app import create_app
from vision_workflow_builder.web.guard import hostname_of_host_header, normalise_origin


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        ("localhost:8765", "localhost"),
        ("LocalHost", "localhost"),
        ("[::1]:8765", "::1"),
        ("::1", "::1"),
        ("", ""),
    ],
)
def test_hostname_of_host_header(value: str, expected: str) -> None:
    """Ports and brackets are removed."""
    assert hostname_of_host_header(value) == expected


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        ("http://LocalHost:5173", "http://localhost:5173"),
        ("http://localhost", "http://localhost:80"),
        ("https://example.com", "https://example.com:443"),
        ("http://[::1]:8765", "http://[::1]:8765"),
        ("null", ""),
        ("file://", ""),
        ("ftp://localhost:21", ""),
        ("http://[bad", ""),
        ("http://localhost:99999", ""),
    ],
)
def test_normalise_origin(value: str, expected: str) -> None:
    """Origins get an explicit port; opaque, malformed and non-web ones give empty text."""
    assert normalise_origin(value) == expected


def test_local_request_passes() -> None:
    """Localhost with a local origin is accepted."""
    client = TestClient(create_app(Settings()), base_url="http://localhost:8765")
    response = client.get("/api/v1/health", headers={"Origin": "http://127.0.0.1:5173"})
    assert response.status_code == 200


def test_foreign_host_is_refused() -> None:
    """A foreign Host header gets 403 with a code."""
    client = TestClient(create_app(Settings()), base_url="http://evil.example")
    response = client.get("/api/v1/health")
    assert response.status_code == 403
    assert response.json()["code"] == "host_not_allowed"


def test_foreign_origin_is_refused() -> None:
    """A foreign or opaque Origin gets 403 with a code."""
    client = TestClient(create_app(Settings()), base_url="http://localhost")
    for origin in ("http://evil.example", "null"):
        response = client.post("/api/v1/health", headers={"Origin": origin})
        assert response.status_code == 403
        assert response.json()["code"] == "origin_not_allowed"


@pytest.mark.parametrize("origin", ["http://localhost:3000", "http://localhost:80", "https://localhost:5173"])
def test_other_local_origin_is_refused(origin: str) -> None:
    """Another port or scheme on a local host is not an allowed origin."""
    client = TestClient(create_app(Settings()), base_url="http://localhost:8765")
    response = client.post("/api/v1/health", headers={"Origin": origin})
    assert response.status_code == 403
    assert response.json()["code"] == "origin_not_allowed"


@pytest.mark.parametrize("origin", ["http://localhost:8765", "http://[::1]:8765", "http://localhost:5173"])
def test_own_and_dev_origins_pass(origin: str) -> None:
    """The app's own origin and the Vite dev origin are accepted."""
    client = TestClient(create_app(Settings()), base_url="http://localhost:8765")
    assert client.get("/api/v1/health", headers={"Origin": origin}).status_code == 200


def test_websocket_refusal_closes_with_policy_violation() -> None:
    """A websocket scope with a bad Origin or Host is closed with code 1008, not answered with HTTP."""
    client = TestClient(create_app(Settings()), base_url="http://localhost:8765")
    with (
        pytest.raises(WebSocketDisconnect) as excinfo,
        client.websocket_connect("/ws", headers={"Origin": "http://localhost:3000"}),
    ):
        pass
    assert excinfo.value.code == 1008


def test_bind_host_is_allowed() -> None:
    """The configured bind host is accepted."""
    client = TestClient(create_app(Settings(host="10.0.0.7")), base_url="http://10.0.0.7:8765")
    assert client.get("/api/v1/health").status_code == 200
