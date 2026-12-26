"""Tests for vision_workflow_builder.web.api.items."""

import io
from pathlib import Path
from typing import Any

from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import Image
from tests.vision_workflow_builder.web.api.conftest import seed_project

from vision_workflow_builder.tasks.models import ItemKind, ItemSpec, SourceKind, VideoSpec
from vision_workflow_builder.tasks.service import TaskService

ITEMS = "/api/v1/items"


def seed_item(app: FastAPI, data: bytes, kind: ItemKind = ItemKind.IMAGE) -> tuple[str, str]:
    """Store an image blob and create a task with one item that points at it.

    Args:
        app: Started app.
        data: Image bytes.
        kind: Item kind.

    Returns:
        The item id and the blob hash.
    """
    runtime = app.state.runtime
    digest = runtime.blobs.put(data)
    project_id = seed_project(app, f"p-{digest[:8]}-{len(data)}")
    frame = kind is ItemKind.FRAME
    spec = ItemSpec(
        kind, digest, len(data), "x.png", video_key="v" if frame else None, frame_index=3 if frame else None
    )
    videos = [VideoSpec("v", digest, len(data), "clip.mp4")] if frame else []
    made = runtime.writer.submit(
        lambda session: TaskService().create_task(session, project_id, "t", SourceKind.FOLDER, [spec], videos)
    ).result()
    page = TaskService()
    item: Any = (
        runtime.writer.submit(lambda session: page.list_items(session, made.task.id)).result().items[0]
    )
    return str(item.id), digest


def make_png() -> bytes:
    """Encode a 600x300 PNG.

    Returns:
        The PNG bytes.
    """
    buffer = io.BytesIO()
    Image.new("RGB", (600, 300), (1, 2, 3)).save(buffer, "PNG")
    return buffer.getvalue()


def test_original_has_type_etag_immutable_cache_and_answers_304(app: FastAPI, client: TestClient) -> None:
    """The original bytes come with the blob-hash tag, immutable caching, and 304 on a repeat."""
    item_id, digest = seed_item(app, make_png())
    response = client.get(f"{ITEMS}/{item_id}/image")
    assert response.status_code == 200 and response.content == make_png()
    assert response.headers["content-type"] == "image/png" and response.headers["etag"] == f'"{digest}"'
    assert "immutable" in response.headers["cache-control"]
    assert response.headers["x-content-type-options"] == "nosniff"
    again = client.get(f"{ITEMS}/{item_id}/image", headers={"If-None-Match": f'"{digest}"'})
    assert again.status_code == 304 and again.content == b"" and again.headers["etag"] == f'"{digest}"'


def test_thumbnail_is_jpeg_bounded_and_cached_under_the_workspace(
    app: FastAPI, client: TestClient, tmp_path: Path
) -> None:
    """A thumbnail is a bounded JPEG kept in the workspace cache, with its own tag."""
    item_id, digest = seed_item(app, make_png())
    response = client.get(f"{ITEMS}/{item_id}/image", params={"size": 128})
    assert response.headers["content-type"] == "image/jpeg" and response.headers["etag"] == f'"{digest}-128"'
    with Image.open(io.BytesIO(response.content)) as image:
        assert image.size == (128, 64)
    assert (tmp_path / "cache" / "thumbnails" / "128").is_dir()
    cached = client.get(
        f"{ITEMS}/{item_id}/image", params={"size": 128}, headers={"If-None-Match": f'"{digest}-128"'}
    )
    assert cached.status_code == 304


def test_video_frame_item_is_served_as_its_image(app: FastAPI, client: TestClient) -> None:
    """A frame item is the decoded frame image stored at import, served like any image."""
    item_id, _ = seed_item(app, make_png(), ItemKind.FRAME)
    response = client.get(f"{ITEMS}/{item_id}/image", params={"size": 256})
    assert response.status_code == 200 and response.headers["content-type"] == "image/jpeg"


def test_errors_use_the_envelope(app: FastAPI, client: TestClient) -> None:
    """Unknown items, odd sizes, traversal-looking ids and missing or broken blobs are refused."""
    unknown = client.get(f"{ITEMS}/nope/image")
    assert unknown.status_code == 404 and unknown.json()["code"] == "item_not_found"
    assert client.get(f"{ITEMS}/..%2F..%2Fsecret/image").status_code == 404
    item_id, _ = seed_item(app, make_png())
    bad_size = client.get(f"{ITEMS}/{item_id}/image", params={"size": 999})
    assert bad_size.status_code == 422 and bad_size.json()["code"] == "validation_error"
    broken, broken_hash = seed_item(app, b"not an image")
    assert client.get(f"{ITEMS}/{broken}/image").json()["code"] == "item_image_unreadable"
    app.state.runtime.blobs.delete(broken_hash)
    gone = client.get(f"{ITEMS}/{broken}/image", params={"size": 128})
    assert gone.status_code == 404 and gone.json()["code"] == "item_image_missing"
