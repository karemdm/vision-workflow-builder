"""Tests for vision_workflow_builder.web.static."""

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from vision_workflow_builder.core.config import Settings
from vision_workflow_builder.core.errors import AppError
from vision_workflow_builder.web.app import create_app
from vision_workflow_builder.web.static import resolve_static_file


def make_client(static_dir: Path) -> TestClient:
    """Create a client serving a given static folder.

    Args:
        static_dir: Folder with the frontend build.

    Returns:
        The client.
    """
    return TestClient(create_app(Settings(), static_dir), base_url="http://localhost")


@pytest.fixture
def built(tmp_path: Path) -> Path:
    """Create a fake frontend build.

    Args:
        tmp_path: Temporary folder.

    Returns:
        The build folder.
    """
    (tmp_path / "assets").mkdir()
    (tmp_path / "index.html").write_text("<html>app</html>", encoding="utf-8")
    (tmp_path / "assets" / "main.js").write_text("console.log(1)", encoding="utf-8")
    return tmp_path


def test_serves_index_assets_and_spa_fallback(built: Path) -> None:
    """Root, assets and client-side routes are served."""
    client = make_client(built)
    assert "app" in client.get("/").text
    assert client.get("/assets/main.js").text == "console.log(1)"
    assert "app" in client.get("/projects/3/annotate").text
    assert "app" in client.get("/..%2f..%2fsecret").text


def test_dotted_spa_route_falls_back_to_index(built: Path) -> None:
    """A client-side route whose last segment has a dot is not a missing file."""
    assert "app" in make_client(built).get("/p/x/v1.2").text


def test_missing_asset_and_unknown_api_are_404(built: Path) -> None:
    """A missing file with an extension and an unknown API path give the error envelope."""
    client = make_client(built)
    assert client.get("/assets/missing.js").json()["code"] == "not_found"
    response = client.get("/api/v1/nothing")
    assert response.status_code == 404
    assert response.json()["code"] == "not_found"


def test_frontend_not_built(tmp_path: Path) -> None:
    """Without a build the root answers a friendly JSON message."""
    response = make_client(tmp_path / "missing").get("/")
    assert response.status_code == 503
    body = response.json()
    assert body["code"] == "frontend_not_built"
    assert "not built" in body["detail"]


def test_resolve_refuses_traversal_by_falling_back(built: Path) -> None:
    """A traversal path falls back to the index; the API prefix is refused."""
    assert resolve_static_file(built, "../x") == built / "index.html"
    with pytest.raises(AppError):
        resolve_static_file(built, "api")
