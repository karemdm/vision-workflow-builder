"""Tests for vision_workflow_builder.media.probe."""

import struct
from collections.abc import Callable
from pathlib import Path

import pytest
from PIL import Image

from vision_workflow_builder.media.errors import MediaError, MediaErrorCode
from vision_workflow_builder.media.probe import display_rotation, probe_image, probe_video

EXIF_ORIENTATION_TAG = 0x0112


def test_probe_image_reports_size_mode_and_bytes(tmp_path: Path) -> None:
    """A valid PNG reports its properties."""
    path = tmp_path / "a.png"
    Image.new("RGB", (30, 20)).save(path)
    info = probe_image(path)
    assert (info.width, info.height, info.mode) == (30, 20, "RGB")
    assert info.byte_size == path.stat().st_size


@pytest.mark.parametrize(
    ("orientation", "expected"), [(1, (30, 20)), (6, (20, 30)), (8, (20, 30)), (3, (30, 20))]
)
def test_probe_image_applies_exif_orientation(
    tmp_path: Path, orientation: int, expected: tuple[int, int]
) -> None:
    """Orientations that rotate by 90 degrees swap the reported size."""
    path = tmp_path / "a.jpg"
    exif = Image.Exif()
    exif[EXIF_ORIENTATION_TAG] = orientation
    Image.new("RGB", (30, 20)).save(path, exif=exif)
    info = probe_image(str(path))
    assert (info.width, info.height) == expected


def test_probe_image_rejects_garbage(tmp_path: Path) -> None:
    """A file that is not an image is reported as corrupt."""
    path = tmp_path / "a.png"
    path.write_bytes(b"not an image")
    with pytest.raises(MediaError) as caught:
        probe_image(path)
    assert caught.value.code is MediaErrorCode.CORRUPT


def test_probe_image_rejects_truncated_file(tmp_path: Path) -> None:
    """A truncated image is reported as corrupt."""
    path = tmp_path / "a.png"
    Image.effect_noise((200, 200), 80).convert("RGB").save(path)
    path.write_bytes(path.read_bytes()[:300])
    with pytest.raises(MediaError) as caught:
        probe_image(path)
    assert caught.value.code is MediaErrorCode.CORRUPT


def test_probe_image_missing_file(tmp_path: Path) -> None:
    """A missing file has its own code."""
    with pytest.raises(MediaError) as caught:
        probe_image(tmp_path / "missing.png")
    assert caught.value.code is MediaErrorCode.NOT_FOUND


def test_probe_video_exact_frame_count(make_video: Callable[..., Path]) -> None:
    """An MP4 reports an exact frame count."""
    info = probe_video(make_video(frame_count=20, fps=10))
    assert (info.width, info.height) == (64, 48)
    assert info.fps == pytest.approx(10.0)
    assert (info.frame_count, info.frame_count_exact) == (20, True)
    assert info.duration_s == pytest.approx(2.0)
    assert info.codec == "h264"
    assert info.byte_size > 0


@pytest.mark.parametrize(
    ("rotation", "size"),
    [(0, (64, 48)), (90, (48, 64)), (180, (64, 48)), (270, (48, 64))],
)
def test_probe_video_reports_the_displayed_size(
    make_video: Callable[..., Path], rotation: int, size: tuple[int, int]
) -> None:
    """The size is the rotated one and the rotation is reported as counter-clockwise degrees."""
    info = probe_video(make_video(rotation=rotation))
    assert (info.width, info.height) == size
    assert info.rotation == rotation


def matrix_bytes(a: float, b: float, c: float, d: float) -> bytes:
    """Pack the 2x2 part of a display matrix as 16.16 fixed point.

    Args:
        a: Matrix entry ``[0][0]``.
        b: Matrix entry ``[0][1]``.
        c: Matrix entry ``[1][0]``.
        d: Matrix entry ``[1][1]``.

    Returns:
        The 36 bytes of the matrix.
    """
    fixed = [round(value * 65536) for value in (a, b, 0, c, d, 0, 0, 0)]
    return struct.pack("<9i", *fixed, 1 << 30)


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        (None, 0),
        (b"\x00" * 8, 0),
        (matrix_bytes(0, 0, 0, 0), 0),
        (matrix_bytes(0, -1, 1, 0), 90),
        (matrix_bytes(-1, 0, 0, -1), 180),
        (matrix_bytes(0, 1, -1, 0), 270),
        (matrix_bytes(0.8, -0.6, 0.6, 0.8), 0),
        (matrix_bytes(0.6, -0.8, 0.8, 0.6), 90),
    ],
)
def test_display_rotation_from_matrix(raw: bytes | None, expected: int) -> None:
    """Missing, malformed and degenerate matrices mean no rotation; angles round to quarter turns."""
    assert display_rotation(raw) == expected


def test_probe_video_estimates_frame_count(make_video: Callable[..., Path]) -> None:
    """A container without a frame count gets an estimate flagged as inexact."""
    info = probe_video(make_video("clip.webm", codec="libvpx"))
    assert info.frame_count == 20
    assert info.frame_count_exact is False


def test_probe_video_rejects_garbage(tmp_path: Path) -> None:
    """A file that is not a video is reported as corrupt."""
    path = tmp_path / "a.mp4"
    path.write_bytes(b"definitely not a video" * 10)
    with pytest.raises(MediaError) as caught:
        probe_video(path)
    assert caught.value.code is MediaErrorCode.CORRUPT


def test_probe_video_missing_file(tmp_path: Path) -> None:
    """A missing video has its own code."""
    with pytest.raises(MediaError) as caught:
        probe_video(tmp_path / "missing.mp4")
    assert caught.value.code is MediaErrorCode.NOT_FOUND


def test_probe_video_without_video_stream(audio_only_file: Path) -> None:
    """An audio-only file has no video stream."""
    with pytest.raises(MediaError) as caught:
        probe_video(audio_only_file)
    assert caught.value.code is MediaErrorCode.NO_VIDEO_STREAM
