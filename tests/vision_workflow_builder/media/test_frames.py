"""Tests for vision_workflow_builder.media.frames."""

from collections.abc import Callable
from pathlib import Path

import pytest
from PIL import Image, ImageStat

from vision_workflow_builder.media.errors import MediaError, MediaErrorCode
from vision_workflow_builder.media.frames import FrameFormat, SamplingPolicy, iter_frames, save_frame


def indexes(path: Path, policy: SamplingPolicy | None = None) -> list[int]:
    """Collect the indexes of the yielded frames.

    Args:
        path: Video file.
        policy: Sampling policy.

    Returns:
        Frame indexes in order.
    """
    return [index for index, _, _ in iter_frames(path, policy)]


def test_all_frames_by_default(make_video: Callable[..., Path]) -> None:
    """Without a policy every frame is yielded with a timestamp and an RGB image."""
    frames = list(iter_frames(make_video(frame_count=20, fps=10)))
    assert [index for index, _, _ in frames] == list(range(20))
    assert frames[5][1] == pytest.approx(0.5)
    assert frames[0][2].mode == "RGB"
    assert frames[0][2].size == (64, 48)


def test_every_nth(make_video: Callable[..., Path]) -> None:
    """Every N-th frame is kept, starting with the first."""
    assert indexes(make_video(), SamplingPolicy(every_nth=6)) == [0, 6, 12, 18]


def test_every_nth_larger_than_video(make_video: Callable[..., Path]) -> None:
    """A step larger than the video still yields the first frame."""
    assert indexes(make_video(), SamplingPolicy(every_nth=500)) == [0]


def test_target_fps_downsamples(make_video: Callable[..., Path]) -> None:
    """Targeting 2 fps on a 10 fps video keeps about every fifth frame."""
    assert indexes(make_video(fps=10), SamplingPolicy(target_fps=2)) == [0, 5, 10, 15]


def test_target_fps_counts_from_first_frame(make_video: Callable[..., Path]) -> None:
    """A stream that starts at 10 s is sampled like one that starts at zero."""
    path = make_video(fps=10, start_frame=100)
    frames = list(iter_frames(path, SamplingPolicy(target_fps=2)))
    assert [index for index, _, _ in frames] == [0, 5, 10, 15]
    assert frames[0][1] == pytest.approx(10.0)


@pytest.mark.parametrize("value", [float("nan"), float("inf"), 0.0, -1.0])
def test_target_fps_must_be_positive_and_finite(value: float) -> None:
    """NaN, infinity, zero and negative rates are rejected."""
    with pytest.raises(MediaError) as caught:
        SamplingPolicy(target_fps=value)
    assert caught.value.code is MediaErrorCode.INVALID_ARGUMENT


def test_target_fps_above_source_keeps_all(make_video: Callable[..., Path]) -> None:
    """A target above the source rate cannot create frames."""
    assert indexes(make_video(), SamplingPolicy(target_fps=100)) == list(range(20))


def test_max_frames_limits_output(make_video: Callable[..., Path]) -> None:
    """The iteration stops after the maximum number of kept frames."""
    assert indexes(make_video(), SamplingPolicy(every_nth=2, max_frames=3)) == [0, 2, 4]


def test_max_frames_zero_yields_nothing(make_video: Callable[..., Path]) -> None:
    """A maximum of zero yields no frames."""
    assert indexes(make_video(), SamplingPolicy(max_frames=0)) == []


def test_cancellation_between_frames(make_video: Callable[..., Path]) -> None:
    """Cancelling mid-way ends the iteration without an error."""
    seen: list[int] = []
    for index, _, _ in iter_frames(make_video(), should_stop=lambda: len(seen) >= 4):
        seen.append(index)
    assert seen == [0, 1, 2, 3]


def test_cancelled_before_start(make_video: Callable[..., Path]) -> None:
    """A callable that is already true yields nothing."""
    assert list(iter_frames(make_video(), should_stop=lambda: True)) == []


def test_iteration_is_deterministic(make_video: Callable[..., Path]) -> None:
    """Two passes yield identical frames."""
    path = make_video()
    first = [(i, t, image.tobytes()) for i, t, image in iter_frames(path)]
    second = [(i, t, image.tobytes()) for i, t, image in iter_frames(path)]
    assert first == second


@pytest.mark.parametrize(
    "kwargs", [{"every_nth": 0}, {"target_fps": 0.0}, {"target_fps": -1.0}, {"max_frames": -1}]
)
def test_invalid_policy(kwargs: dict[str, float]) -> None:
    """Out-of-range policy values are rejected."""
    with pytest.raises(MediaError) as caught:
        SamplingPolicy(**kwargs)  # type: ignore[arg-type]
    assert caught.value.code is MediaErrorCode.INVALID_ARGUMENT


def test_missing_video(tmp_path: Path) -> None:
    """A missing file raises when iteration starts."""
    with pytest.raises(MediaError) as caught:
        list(iter_frames(tmp_path / "missing.mp4"))
    assert caught.value.code is MediaErrorCode.NOT_FOUND


def test_corrupt_video(tmp_path: Path) -> None:
    """A file that is not a video is reported as corrupt."""
    path = tmp_path / "a.mp4"
    path.write_bytes(b"garbage" * 50)
    with pytest.raises(MediaError) as caught:
        list(iter_frames(path))
    assert caught.value.code is MediaErrorCode.CORRUPT


def test_audio_only_file_has_no_video_stream(audio_only_file: Path) -> None:
    """A file without a video stream gets a dedicated code."""
    with pytest.raises(MediaError) as caught:
        list(iter_frames(audio_only_file))
    assert caught.value.code is MediaErrorCode.NO_VIDEO_STREAM


def test_save_png_uses_deterministic_name(tmp_path: Path) -> None:
    """PNG frames are named by zero-padded index and the directory is created."""
    target = save_frame(Image.new("RGB", (8, 8), "red"), tmp_path / "out" / "frames", 42)
    assert target == tmp_path / "out" / "frames" / "frame_00000042.png"
    with Image.open(target) as saved:
        assert saved.size == (8, 8)
        assert saved.format == "PNG"


def test_save_jpeg_quality_changes_size(tmp_path: Path) -> None:
    """A lower JPEG quality produces a smaller file."""
    noise = Image.effect_noise((64, 64), 60).convert("RGB")
    high = save_frame(noise, tmp_path / "high", 1, FrameFormat.JPEG, quality=95)
    low = save_frame(noise, tmp_path / "low", 1, FrameFormat.JPEG, quality=10)
    assert high.name == "frame_00000001.jpg"
    assert low.stat().st_size < high.stat().st_size


def test_save_jpeg_converts_alpha(tmp_path: Path) -> None:
    """Images with alpha can still be saved as JPEG."""
    target = save_frame(Image.new("RGBA", (8, 8)), tmp_path, 0, FrameFormat.JPEG)
    assert target.exists()


@pytest.mark.parametrize("quality", [0, 96])
def test_save_jpeg_rejects_bad_quality(tmp_path: Path, quality: int) -> None:
    """JPEG quality must be between 1 and 95."""
    with pytest.raises(MediaError):
        save_frame(Image.new("RGB", (8, 8)), tmp_path, 0, FrameFormat.JPEG, quality=quality)


def edge_means(image: Image.Image) -> dict[str, float]:
    """Measure the brightness of the four borders of an image.

    Args:
        image: Frame to measure.

    Returns:
        Mean luma of the left, right, top and bottom quarter strips.
    """
    gray = image.convert("L")
    width, height = gray.size
    strips = {
        "left": (0, 0, width // 4, height),
        "right": (width - width // 4, 0, width, height),
        "top": (0, 0, width, height // 4),
        "bottom": (0, height - height // 4, width, height),
    }
    return {name: ImageStat.Stat(gray.crop(box)).mean[0] for name, box in strips.items()}


@pytest.mark.parametrize(
    ("rotation", "size", "bright_edge"),
    [(0, (64, 48), "left"), (90, (48, 64), "bottom"), (180, (64, 48), "right"), (270, (48, 64), "top")],
)
def test_frames_are_upright(
    make_video: Callable[..., Path], rotation: int, size: tuple[int, int], bright_edge: str
) -> None:
    """The stored bright strip on the left ends up where the counter-clockwise rotation puts it."""
    _, _, image = next(iter_frames(make_video(frame_count=1, rotation=rotation)))
    assert image.size == size
    means = edge_means(image)
    assert max(means, key=lambda name: means[name]) == bright_edge
