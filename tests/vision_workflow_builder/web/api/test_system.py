"""Tests for vision_workflow_builder.web.api.system."""

from pathlib import Path

from fastapi.testclient import TestClient

from vision_workflow_builder.core.config import Settings
from vision_workflow_builder.web.app import create_app


def make_client(settings: Settings | None = None) -> TestClient:
    """Create a client with a local host name.

    Args:
        settings: Settings to use.

    Returns:
        The client.
    """
    return TestClient(create_app(settings or Settings()), base_url="http://localhost")


def test_health() -> None:
    """Health reports ok and no cloud sync for a plain folder."""
    body = make_client(Settings(workspace_dir=Path("/plain/ws"))).get("/api/v1/health").json()
    assert body == {"status": "ok", "workspace_cloud_sync": None}


def test_health_flags_cloud_sync() -> None:
    """Health reports the provider when the workspace is in a synced folder."""
    body = make_client(Settings(workspace_dir=Path("/home/u/Dropbox/ws"))).get("/api/v1/health").json()
    assert body["workspace_cloud_sync"] == "Dropbox"


def test_version() -> None:
    """The version endpoint names the API version."""
    body = make_client().get("/api/v1/system/version").json()
    assert body["api"] == "v1"
    assert body["version"]


def test_devices_with_refresh() -> None:
    """The devices endpoint returns CPU, memory and GPU lists."""
    client = make_client()
    for query in ("", "?refresh=true"):
        body = client.get(f"/api/v1/system/devices{query}").json()
        assert body["cpu"]["logical_cores"] >= 1
        assert body["memory_total_bytes"] > 0
        assert isinstance(body["cuda_gpus"], list)
        assert isinstance(body["mps_available"], bool)
