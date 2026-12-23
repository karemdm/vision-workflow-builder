"""Tests for vision_workflow_builder.web.guard."""

import pytest
from fastapi.testclient import TestClient

from vision_workflow_builder.core.config import Settings
from vision_workflow_builder.web.app import create_app
from vision_workflow_builder.web.guard import hostname_of_host_header, hostname_of_origin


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


def test_hostname_of_origin() -> None:
    """Origins give their host name; opaque or malformed ones give empty text."""
    assert hostname_of_origin("http://localhost:5173") == "localhost"
    assert hostname_of_origin("null") == ""
    assert hostname_of_origin("http://[bad") == ""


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


def test_bind_host_is_allowed() -> None:
    """The configured bind host is accepted."""
    client = TestClient(create_app(Settings(host="10.0.0.7")), base_url="http://10.0.0.7:8765")
    assert client.get("/api/v1/health").status_code == 200
