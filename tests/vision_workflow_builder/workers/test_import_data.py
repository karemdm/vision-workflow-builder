"""Tests for vision_workflow_builder.workers.import_data."""

import json
import sys
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import pytest
from PIL import Image
from tests.vision_workflow_builder.media.conftest import write_image
from tests.vision_workflow_builder.workers.conftest import ACTIVITY_ID, result_of, run_import_worker, types_of

from vision_workflow_builder.activities.protocol import MessageType
from vision_workflow_builder.media import parallel
from vision_workflow_builder.media.errors import MediaError, MediaErrorCode
from vision_workflow_builder.workers import import_data
from vision_workflow_builder.workers.emit import CANCEL_FILE_NAME
from vision_workflow_builder.workers.import_data import MANIFEST_NAME, STAGING_NAME, main


def manifest_of(activity_dir: Path) -> dict[str, Any]:
    """Read the manifest the worker wrote.

    Args:
        activity_dir: Activity folder.

    Returns:
        The decoded manifest.
    """
    decoded: dict[str, Any] = json.loads((activity_dir / MANIFEST_NAME).read_text(encoding="utf-8"))
    return decoded


@pytest.fixture
def photos(tmp_path: Path) -> Path:
    """Build a folder with distinct images, a near-duplicate pair, a corrupt file and a text file.

    Args:
        tmp_path: Temporary folder.

    Returns:
        The folder.
    """
    folder = tmp_path / "photos"
    folder.mkdir()
    for name, block in (("a.png", 0), ("b.png", 1), ("c.png", 24), ("d.png", 40)):
        write_image(folder / name, block)
    (folder / "broken.jpg").write_bytes(b"not an image")
    (folder / "notes.txt").write_text("hello")
    return folder


def test_folder_import_writes_manifest_and_result(tmp_path: Path, photos: Path) -> None:
    """Readable images are listed, the near-duplicate pair is grouped, the rest is reported."""
    activity = tmp_path / "act"
    code, messages = run_import_worker(activity, {"path": str(photos), "name": "Photos", "job_size": 10})
    assert code == 0
    kinds = types_of(messages)
    assert kinds[0] is MessageType.HELLO and kinds[-2:] == [MessageType.RESULT, MessageType.DONE]
    result = result_of(messages)
    assert (result["source_kind"], result["items"], result["near_duplicate_groups"]) == ("folder", 4, 1)
    assert {entry["reason"] for entry in result["skipped_sample"]} == {"corrupt", "unsupported"}
    manifest = manifest_of(activity)
    assert [Path(entry["path"]).name for entry in manifest["items"]] == ["a.png", "b.png", "c.png", "d.png"]
    assert manifest["groups"] == [[0, 1]]
    assert (manifest["name"], manifest["job_size"]) == ("Photos", 10)
    assert manifest["items"][0]["staged"] is False and manifest["video"] is None
    assert not (activity / STAGING_NAME).exists()


def test_name_defaults_to_the_source_name(tmp_path: Path, photos: Path) -> None:
    """Without a name the folder name is used."""
    activity = tmp_path / "act"
    run_import_worker(activity, {"path": str(photos)})
    assert manifest_of(activity)["name"] == "photos"


def test_video_import_stages_sampled_frames(tmp_path: Path, make_video: Callable[..., Path]) -> None:
    """A 2 s clip at 10 fps sampled at 5 fps gives 10 staged frames with hashes and timestamps."""
    video = make_video(frame_count=20, fps=10)
    activity = tmp_path / "act"
    code, messages = run_import_worker(activity, {"path": str(video), "target_fps": 5})
    assert code == 0 and messages[-1].type is MessageType.DONE
    manifest = manifest_of(activity)
    assert manifest["source_kind"] == "video"
    assert [item["frame_index"] for item in manifest["items"]] == list(range(0, 20, 2))
    assert manifest["items"][1]["timestamp_seconds"] == pytest.approx(0.2)
    assert all(item["staged"] and Path(item["path"]).is_file() for item in manifest["items"])
    assert manifest["items"][0]["source_name"] == "clip_frame_00000000.jpg"
    assert manifest["video"]["source_name"] == "clip.mp4"
    assert manifest["video"]["duration_seconds"] == pytest.approx(2.0, abs=0.2)
    assert Image.open(manifest["items"][0]["path"]).size == (64, 48)


@pytest.mark.parametrize(
    ("params", "expected"),
    [({"every_nth": 8}, [0, 8, 16]), ({"max_frames": 3, "every_nth": 1}, [0, 1, 2])],
)
def test_video_sampling_options(
    tmp_path: Path, make_video: Callable[..., Path], params: dict[str, Any], expected: list[int]
) -> None:
    """``every_nth`` and ``max_frames`` reach the sampling policy; png frames keep their extension."""
    video = make_video(frame_count=20, fps=10)
    activity = tmp_path / "act"
    run_import_worker(activity, {"path": str(video), "frame_format": "png", **params})
    items = manifest_of(activity)["items"]
    assert [item["frame_index"] for item in items] == expected
    assert items[0]["path"].endswith(".png")


def test_still_video_frames_form_one_near_duplicate_group(
    tmp_path: Path, make_video: Callable[..., Path]
) -> None:
    """Identical frames land in a single group, so they can never cross a split."""
    video = make_video(frame_count=10, fps=10, still=True)
    activity = tmp_path / "act"
    run_import_worker(activity, {"path": str(video), "every_nth": 2})
    assert manifest_of(activity)["groups"] == [[0, 1, 2, 3, 4]]


def test_cancel_during_folder_scan_leaves_no_result(
    tmp_path: Path, photos: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A cancel that appears mid-run stops the scan threads early, without a manifest, result or done."""
    activity = tmp_path / "act"
    monkeypatch.setattr(parallel, "MAX_WORKERS", 1)
    monkeypatch.setattr(parallel, "AHEAD_PER_WORKER", 1)
    original = import_data.hash_image
    calls: list[Path] = []

    def hash_then_cancel(path: Path) -> int:
        calls.append(path)
        if len(calls) == 2:
            (activity / CANCEL_FILE_NAME).touch()
        return original(path)

    monkeypatch.setattr(import_data, "hash_image", hash_then_cancel)
    code, messages = run_import_worker(activity, {"path": str(photos)})
    assert code == 0 and 2 <= len(calls) <= 3 < 5  # 5 image files; one may already be running
    assert MessageType.RESULT not in types_of(messages) and MessageType.DONE not in types_of(messages)
    assert not (activity / MANIFEST_NAME).exists()


def test_cancel_during_video_removes_staged_frames(
    tmp_path: Path, make_video: Callable[..., Path], monkeypatch: pytest.MonkeyPatch
) -> None:
    """Cancelling while frames are being saved deletes the staging folder."""
    activity = tmp_path / "act"
    original = import_data.save_frame
    saved: list[int] = []

    def save_then_cancel(*args: Any, **kwargs: Any) -> Path:
        saved.append(1)
        if len(saved) == 3:
            (activity / CANCEL_FILE_NAME).touch()
        return original(*args, **kwargs)

    monkeypatch.setattr(import_data, "save_frame", save_then_cancel)
    code, messages = run_import_worker(
        activity, {"path": str(make_video(frame_count=20, fps=10)), "every_nth": 1}
    )
    assert code == 0 and len(saved) == 3
    assert MessageType.DONE not in types_of(messages)
    assert not (activity / STAGING_NAME).exists() and not (activity / MANIFEST_NAME).exists()


def test_decode_error_after_some_frames_keeps_them(
    tmp_path: Path, make_video: Callable[..., Path], monkeypatch: pytest.MonkeyPatch
) -> None:
    """A video that breaks half way is imported up to the break and reported."""
    real = import_data.iter_frames

    def broken(*args: Any, **kwargs: Any) -> Iterator[tuple[int, float, Image.Image]]:
        for position, frame in enumerate(real(*args, **kwargs)):
            if position == 2:
                raise MediaError(MediaErrorCode.CORRUPT, "boom")
            yield frame

    monkeypatch.setattr(import_data, "iter_frames", broken)
    activity = tmp_path / "act"
    code, messages = run_import_worker(
        activity, {"path": str(make_video(frame_count=20, fps=10)), "every_nth": 1}
    )
    assert code == 0 and MessageType.WARNING in types_of(messages)
    result = result_of(messages)
    assert result["items"] == 2 and result["skipped_sample"][0]["reason"] == "decode_error"


@pytest.mark.parametrize(
    ("kind", "params", "code"),
    [
        ("missing", {}, "bad_source"),
        ("text", {}, "bad_source"),
        ("empty_folder", {}, "no_items"),
        ("corrupt_folder", {}, "no_items"),
        ("fake_video", {}, "corrupt"),
        ("folder", {"job_size": "many"}, "invalid_parameters"),
        ("video", {"target_fps": -1}, "invalid_argument"),
    ],
)
def test_errors_are_reported_with_a_code(
    tmp_path: Path, make_video: Callable[..., Path], kind: str, params: dict[str, Any], code: str
) -> None:
    """Unusable sources end with an ``error`` message, exit code 1 and no manifest."""
    sources: dict[str, Path] = {
        "missing": tmp_path / "nothing",
        "text": tmp_path / "notes.txt",
        "empty_folder": tmp_path / "empty",
        "corrupt_folder": tmp_path / "corrupt",
        "fake_video": tmp_path / "fake.mp4",
        "folder": tmp_path / "ok",
        "video": make_video(),
    }
    (tmp_path / "notes.txt").write_text("x")
    (tmp_path / "fake.mp4").write_bytes(b"not a video")
    for folder in ("empty", "corrupt", "ok"):
        (tmp_path / folder).mkdir()
    (tmp_path / "corrupt" / "x.png").write_bytes(b"bad")
    write_image(tmp_path / "ok" / "a.png")
    activity = tmp_path / "act"
    exit_code, messages = run_import_worker(activity, {"path": str(sources[kind]), **params})
    assert exit_code == 1
    error = messages[-1]
    assert error.type is MessageType.ERROR and error.payload["code"] == code
    assert not (activity / MANIFEST_NAME).exists() and not (activity / STAGING_NAME).exists()


def test_main_reads_the_activity_folder_from_argv(
    tmp_path: Path, photos: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    """The module entry point runs the worker and prints protocol lines."""
    activity = tmp_path / "act"
    run_import_worker(activity, {"path": str(photos)})
    (activity / MANIFEST_NAME).unlink()
    assert main([sys.argv[0], str(activity)]) == 0
    assert ACTIVITY_ID in capsys.readouterr().out
    assert (activity / MANIFEST_NAME).is_file()
