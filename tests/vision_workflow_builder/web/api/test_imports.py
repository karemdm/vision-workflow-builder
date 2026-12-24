"""Tests for vision_workflow_builder.web.api.imports."""

import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from tests.vision_workflow_builder.media.conftest import write_image
from tests.vision_workflow_builder.web.api.conftest import seed_project

from vision_workflow_builder.web.api.imports import get_import_roots

PROJECTS = "/api/v1/projects"
ACTIVITIES = "/api/v1/activities"
WAIT_SECONDS = 120.0


def make_photos(folder: Path, count: int = 3) -> Path:
    """Write distinct small images, one text file and one image in a sub-folder.

    Args:
        folder: Folder to fill.
        count: Number of images in the top folder.

    Returns:
        The folder.
    """
    folder.mkdir()
    for index in range(count):
        write_image(folder / f"img{index}.png", block_x=index * 16)
    (folder / "notes.txt").write_text("not an image", encoding="utf-8")
    (folder / "deeper").mkdir()
    write_image(folder / "deeper" / "far.png", block_x=8)
    return folder


def wait_for_activity(client: TestClient, activity_id: str) -> dict[str, Any]:
    """Poll an activity until it is done or failed.

    Args:
        client: Test client.
        activity_id: Activity to follow.

    Returns:
        The finished activity.
    """
    deadline = time.monotonic() + WAIT_SECONDS
    while time.monotonic() < deadline:
        activity: dict[str, Any] = client.get(f"{ACTIVITIES}/{activity_id}").json()
        if activity["status"] in ("done", "failed", "cancelled"):
            return activity
        time.sleep(0.2)
    raise AssertionError(f"activity {activity_id} did not finish")


def test_folder_import_end_to_end_creates_the_task(app: FastAPI, client: TestClient, tmp_path: Path) -> None:
    """Starting an import queues the activity; when it is done the task is listed with its jobs."""
    pid = seed_project(app, "p")
    photos = make_photos(tmp_path / "photos")
    response = client.post(f"{PROJECTS}/{pid}/imports", json={"path": str(photos), "job_size": 2})
    assert response.status_code == 202
    queued = response.json()
    assert queued["kind"] == "data.import" and queued["status"] == "waiting" and queued["project_id"] == pid
    assert queued["params"]["name"] == "photos"
    finished = wait_for_activity(client, queued["id"])
    assert finished["status"] == "done", finished["error"]
    result = finished["result"]
    assert result["task_id"] == queued["id"] and result["items"] == 4 and result["jobs"] == 2
    assert result["skipped"] == 1 and result["skipped_sample"] == [
        {"path": str(photos / "notes.txt"), "reason": "unsupported"}
    ]
    tasks = client.get(f"{PROJECTS}/{pid}/tasks").json()
    assert [(task["id"], task["name"], task["item_count"]) for task in tasks["items"]] == [
        (queued["id"], "photos", 4)
    ]
    assert len(client.get(f"/api/v1/tasks/{queued['id']}/jobs").json()["items"]) == 2


def test_folder_preview_counts_files_without_decoding(
    client: TestClient, app: FastAPI, tmp_path: Path
) -> None:
    """The preview lists supported and unsupported files, samples and the job estimate."""
    pid = seed_project(app, "p")
    photos = make_photos(tmp_path / "photos")
    body = client.post(
        f"{PROJECTS}/{pid}/imports/preview", json={"path": str(photos), "job_size": 3, "name": "Mine"}
    ).json()
    assert body["kind"] == "folder" and body["name"] == "Mine" and body["video"] is None
    assert (body["files"], body["unsupported"]) == (4, 1)
    assert (body["estimated_items"], body["estimated_jobs"]) == (4, 2)
    assert body["estimated_bytes"] > 0
    assert body["samples"] == ["deeper/far.png", "img0.png", "img1.png", "img2.png"]
    flat = client.post(f"{PROJECTS}/{pid}/imports/preview", json={"path": str(photos), "recursive": False})
    assert flat.json()["files"] == 3 and "deeper/far.png" not in flat.json()["samples"]


@pytest.mark.parametrize(
    ("options", "items", "samples"),
    [
        ({"target_fps": 1.0}, 2, ["0", "10"]),
        ({"every_nth": 5}, 4, ["0", "5", "10", "15"]),
        ({"every_nth": 1, "max_frames": 3, "frame_format": "png"}, 3, ["0", "1", "2"]),
    ],
)
def test_video_preview_estimates_the_kept_frames(
    app: FastAPI,
    client: TestClient,
    make_video: Callable[..., Path],
    options: dict[str, Any],
    items: int,
    samples: list[str],
) -> None:
    """A video is probed and the frames the sampling policy keeps are counted from its frame rate."""
    pid = seed_project(app, "p")
    video = make_video("clip.mp4", frame_count=20, fps=10)
    body = client.post(f"{PROJECTS}/{pid}/imports/preview", json={"path": str(video), **options}).json()
    assert body["kind"] == "video" and body["name"] == "clip" and body["files"] == 1
    assert body["unsupported"] == 0 and body["video"]["width"] == 64 and body["video"]["height"] == 48
    assert body["video"]["frame_count"] == 20 and body["video"]["rotation"] == 0
    assert (body["estimated_items"], body["estimated_jobs"]) == (items, 1)
    assert body["estimated_bytes"] > video.stat().st_size and body["samples"] == samples


@pytest.mark.parametrize("endpoint", ["imports", "imports/preview"])
class TestRefusals:
    """Requests both endpoints refuse the same way."""

    def test_unknown_and_archived_projects(
        self, app: FastAPI, client: TestClient, tmp_path: Path, endpoint: str
    ) -> None:
        """A missing project is 404 and an archived one 409, before the path is looked at."""
        missing = client.post(f"{PROJECTS}/nope/{endpoint}", json={"path": str(tmp_path)})
        assert missing.status_code == 404 and missing.json()["code"] == "project_not_found"
        pid = seed_project(app, "p")
        client.post(f"{PROJECTS}/{pid}/archive")
        archived = client.post(f"{PROJECTS}/{pid}/{endpoint}", json={"path": str(tmp_path)})
        assert archived.status_code == 409 and archived.json()["code"] == "project_archived"

    @pytest.mark.parametrize(
        ("body", "status", "code"),
        [
            ({"path": "C:/data/../secret"}, 400, "path_unsafe"),
            ({"path": "relative/folder"}, 422, "validation_error"),
            ({"path": "{missing}"}, 422, "validation_error"),
            ({"path": "{text}"}, 422, "validation_error"),
            ({"path": "{folder}", "job_size": 0}, 422, "validation_error"),
            ({"path": "{folder}", "unknown": 1}, 422, "validation_error"),
            ({"path": "{folder}", "frame_format": "gif"}, 422, "validation_error"),
            ({"path": ""}, 422, "validation_error"),
        ],
    )
    def test_invalid_requests(
        self,
        app: FastAPI,
        client: TestClient,
        tmp_path: Path,
        endpoint: str,
        body: dict[str, Any],
        status: int,
        code: str,
    ) -> None:
        """Unsafe, missing, wrongly typed or unknown values are refused with the error envelope."""
        pid = seed_project(app, "p")
        (tmp_path / "notes.txt").write_text("x", encoding="utf-8")
        names = {"{missing}": tmp_path / "gone", "{text}": tmp_path / "notes.txt", "{folder}": tmp_path}
        sent = {key: str(names.get(value, value)) if key == "path" else value for key, value in body.items()}
        response = client.post(f"{PROJECTS}/{pid}/{endpoint}", json=sent)
        assert response.status_code == status and response.json()["code"] == code

    def test_path_outside_the_allowed_roots(
        self, app: FastAPI, client: TestClient, tmp_path: Path, endpoint: str
    ) -> None:
        """When roots are configured a source outside them is refused as unsafe."""
        pid = seed_project(app, "p")
        allowed = tmp_path / "allowed"
        allowed.mkdir()
        app.dependency_overrides[get_import_roots] = lambda: (allowed,)
        response = client.post(f"{PROJECTS}/{pid}/{endpoint}", json={"path": str(tmp_path)})
        assert response.status_code == 400 and response.json()["code"] == "path_unsafe"


def test_default_import_roots_allow_any_path() -> None:
    """The design defines no import roots, so the seam returns none."""
    assert get_import_roots() == ()


def test_unreadable_video_preview_is_a_validation_error(
    app: FastAPI, client: TestClient, tmp_path: Path
) -> None:
    """A video file that cannot be opened is refused by the preview instead of failing later."""
    pid = seed_project(app, "p")
    broken = tmp_path / "broken.mp4"
    broken.write_bytes(b"not a video at all")
    response = client.post(f"{PROJECTS}/{pid}/imports/preview", json={"path": str(broken)})
    assert response.status_code == 422 and response.json()["params"] == {"field": "path"}
