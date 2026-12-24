"""Tests for vision_workflow_builder.tasks.import_preview (the endpoints cover the full previews)."""

from pathlib import Path

from vision_workflow_builder.media.frames import SamplingPolicy
from vision_workflow_builder.media.probe import VideoInfo
from vision_workflow_builder.tasks.import_preview import kept_frames, size_of


def test_size_of_a_missing_file_is_zero(tmp_path: Path) -> None:
    """A file that vanished or cannot be read counts as empty instead of failing the preview."""
    present = tmp_path / "a.bin"
    present.write_bytes(b"abc")
    assert size_of(present) == 3 and size_of(tmp_path / "gone.bin") == 0


def test_kept_frames_of_a_video_without_a_frame_rate() -> None:
    """Without a frame rate every frame is at time zero, so only the first one is kept for a target rate."""
    info = VideoInfo(64, 48, 0.0, 10, False, 0.0, "h264", 1)
    assert kept_frames(SamplingPolicy(target_fps=1.0), info) == (1, [0])


def test_kept_frames_lists_at_most_six_indexes() -> None:
    """Every frame is kept and counted, but only the first six indexes are sampled."""
    info = VideoInfo(64, 48, 10.0, 20, True, 2.0, "h264", 1)
    assert kept_frames(SamplingPolicy(every_nth=1), info) == (20, [0, 1, 2, 3, 4, 5])
