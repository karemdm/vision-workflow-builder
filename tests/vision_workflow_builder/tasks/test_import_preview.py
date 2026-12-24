"""Tests for vision_workflow_builder.tasks.import_preview (the endpoints cover the full previews)."""

import itertools
from pathlib import Path

import pytest
from tests.vision_workflow_builder.media.conftest import make_photos

from vision_workflow_builder.media.frames import SamplingPolicy, is_selected
from vision_workflow_builder.media.probe import VideoInfo
from vision_workflow_builder.tasks import import_preview
from vision_workflow_builder.tasks.import_preview import (
    SAMPLE_COUNT,
    ImportPreview,
    ScanBudget,
    kept_count,
    kept_frames,
    preview_folder,
    size_of,
)

FRAME_COUNTS = [0, 1, 2, 7, 20, 100, 1001]
FRAME_RATES = [0.0, 1.0, 10.0, 24.0, 29.97, 60.0]
POLICIES = [
    *(SamplingPolicy(target_fps=rate) for rate in (0.5, 1.0, 2.5, 10.0, 24.0, 30.0, 1000.0)),
    *(SamplingPolicy(every_nth=step) for step in (1, 3, 7)),
]
MAX_FRAMES = [None, 0, 1, 5, 1000]


def info_of(frame_count: int, fps: float) -> VideoInfo:
    """Build a probed video with the given frame count and rate.

    Args:
        frame_count: Number of frames.
        fps: Frames per second (``0`` for unknown).

    Returns:
        The video description.
    """
    return VideoInfo(64, 48, fps, frame_count, True, 0.0, "h264", 1)


def count_by_decoding_rules(policy: SamplingPolicy, info: VideoInfo) -> tuple[int, list[int]]:
    """Count the kept frames the slow way, asking ``is_selected`` about every frame.

    Args:
        policy: Sampling policy.
        info: Probed video.

    Returns:
        The number of frames kept and the first ``SAMPLE_COUNT`` indexes.
    """
    kept = 0
    first: list[int] = []
    for index in range(info.frame_count):
        if policy.max_frames is not None and kept >= policy.max_frames:
            break
        if is_selected(policy, index, index / info.fps if info.fps > 0 else 0.0, kept):
            kept += 1
            if len(first) < SAMPLE_COUNT:
                first.append(index)
    return kept, first


def test_size_of_a_missing_file_is_zero(tmp_path: Path) -> None:
    """A file that vanished or cannot be read counts as empty instead of failing the preview."""
    present = tmp_path / "a.bin"
    present.write_bytes(b"abc")
    assert size_of(present) == 3 and size_of(tmp_path / "gone.bin") == 0


@pytest.mark.parametrize("fps", FRAME_RATES)
@pytest.mark.parametrize("frame_count", FRAME_COUNTS)
def test_kept_frames_equal_what_is_selected_frame_by_frame(frame_count: int, fps: float) -> None:
    """The arithmetic count and sample indexes match counting ``is_selected`` over every frame."""
    info = info_of(frame_count, fps)
    for policy, max_frames in itertools.product(POLICIES, MAX_FRAMES):
        limited = SamplingPolicy(policy.every_nth, policy.target_fps, max_frames)
        expected = count_by_decoding_rules(limited, info)
        assert kept_frames(limited, info) == expected, (limited, info)
        assert kept_count(limited, info) == expected[0]


def test_kept_frames_lists_at_most_six_indexes() -> None:
    """Every frame is kept and counted, but only the first six indexes are sampled."""
    assert kept_frames(SamplingPolicy(every_nth=1), info_of(20, 10.0)) == (20, [0, 1, 2, 3, 4, 5])


def test_scan_budget_stops_on_entries_and_on_time() -> None:
    """The budget says stop after its entry limit or its time limit, and stays stopped."""
    by_entries = ScanBudget(2, 100.0)
    assert [by_entries(), by_entries(), by_entries(), by_entries()] == [False, False, True, True]
    now = [0.0]
    by_time = ScanBudget(100, 5.0, clock=lambda: now[0])
    assert by_time() is False
    now[0] = 5.5
    assert by_time() is True and by_time.exhausted


def test_folder_scan_stops_at_the_limit_and_reports_it(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Past the entry limit the preview describes what it saw and says it was truncated."""
    folder = make_photos(tmp_path / "photos", range(6))
    monkeypatch.setattr(import_preview, "MAX_PREVIEW_FILES", 3)
    cut = preview_folder(folder, "photos", True, 10)
    assert cut.truncated and cut.files == 3 and cut.estimated_items == 3 and cut.estimated_jobs == 1
    monkeypatch.setattr(import_preview, "MAX_PREVIEW_FILES", 1000)
    whole = preview_folder(folder, "photos", True, 10)
    assert not whole.truncated and whole.files == 6


def test_folder_scan_stops_when_the_time_is_over(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """A spent time budget ends the scan too."""
    folder = make_photos(tmp_path / "photos", range(3))
    monkeypatch.setattr(import_preview, "PREVIEW_SECONDS", -1.0)
    preview: ImportPreview = preview_folder(folder, "photos", True, 10)
    assert preview.truncated and preview.files == 0
