"""Tests for vision_workflow_builder.media.formats."""

from pathlib import Path

import pytest

from vision_workflow_builder.media.formats import IMAGE_EXTENSIONS, VIDEO_EXTENSIONS, MediaKind, classify_path


@pytest.mark.parametrize("extension", sorted(IMAGE_EXTENSIONS))
def test_image_extensions_are_images(extension: str) -> None:
    """Every supported image extension is classified as an image."""
    assert classify_path(f"photo{extension}") is MediaKind.IMAGE


@pytest.mark.parametrize("extension", sorted(VIDEO_EXTENSIONS))
def test_video_extensions_are_videos(extension: str) -> None:
    """Every supported video extension is classified as a video."""
    assert classify_path(Path(f"clip{extension}")) is MediaKind.VIDEO


def test_classification_ignores_case() -> None:
    """Upper-case extensions are recognised."""
    assert classify_path("A/B/PHOTO.JPG") is MediaKind.IMAGE
    assert classify_path("CLIP.MP4") is MediaKind.VIDEO


@pytest.mark.parametrize("name", ["notes.txt", "archive.zip", "noextension", ".png", "photo.png.bak"])
def test_unsupported_names_are_none(name: str) -> None:
    """Other files are not media."""
    assert classify_path(name) is None
