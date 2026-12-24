"""Tests for vision_workflow_builder.web.import_schemas."""

import pytest
from pydantic import ValidationError

from vision_workflow_builder.media.probe import VideoInfo
from vision_workflow_builder.tasks.import_preview import ImportPreview
from vision_workflow_builder.tasks.importing import ImportSpec
from vision_workflow_builder.web.import_schemas import ImportPreviewResponse, ImportRequest


def test_request_becomes_the_domain_spec() -> None:
    """Every field of the body reaches the spec; omitted ones take the defaults."""
    spec = ImportRequest(path="/data", every_nth=3, max_frames=9, frame_format="png").to_spec()
    assert spec == ImportSpec("/data", every_nth=3, max_frames=9, frame_format="png")
    assert ImportRequest(path="/data").to_spec() == ImportSpec("/data")


@pytest.mark.parametrize("changes", [{"target_fps": float("nan")}, {"max_frames": 0}, {"extra": 1}])
def test_request_refuses_values_the_domain_would_not_accept(changes: dict[str, object]) -> None:
    """Out-of-range, non-finite and unknown fields fail validation."""
    with pytest.raises(ValidationError):
        ImportRequest(path="/data", **changes)  # type: ignore[arg-type]


@pytest.mark.parametrize("truncated", [False, True])
def test_response_from_a_folder_preview(truncated: bool) -> None:
    """A folder preview has no video and carries the truncated flag; it defaults to false."""
    preview = ImportPreview("folder", "photos", 4, 1, None, 4, 2, 100, ("a.png",), truncated)
    response = ImportPreviewResponse.from_preview(preview)
    assert response.kind == "folder" and response.video is None and response.samples == ["a.png"]
    assert response.truncated is truncated
    assert ImportPreview("folder", "p", 0, 0, None, 0, 0, 0, ()).truncated is False


def test_response_from_a_video_preview() -> None:
    """A video preview carries its probed properties and is never truncated."""
    info = VideoInfo(64, 48, 10.0, 20, True, 2.0, "h264", 5, 90)
    response = ImportPreviewResponse.from_preview(
        ImportPreview("video", "clip", 1, 0, info, 2, 1, 9, ("0", "10"))
    )
    assert response.kind == "video" and response.truncated is False
    assert response.video is not None
    assert (response.video.width, response.video.frame_count, response.video.rotation) == (64, 20, 90)
