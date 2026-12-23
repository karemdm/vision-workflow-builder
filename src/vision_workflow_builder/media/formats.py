"""Supported media file extensions and path classification."""

from enum import StrEnum
from pathlib import Path

IMAGE_EXTENSIONS = frozenset({".jpg", ".jpeg", ".png", ".bmp", ".tif", ".tiff", ".webp"})
VIDEO_EXTENSIONS = frozenset({".mp4", ".mov", ".avi", ".mkv", ".webm"})


class MediaKind(StrEnum):
    """Kind of media a file holds."""

    IMAGE = "image"
    VIDEO = "video"


def classify_path(path: Path | str) -> MediaKind | None:
    """Classify a file by its extension, case-insensitively.

    Args:
        path: File path; the file does not need to exist.

    Returns:
        The media kind, or ``None`` when the extension is not supported.
    """
    suffix = Path(path).suffix.lower()
    if suffix in IMAGE_EXTENSIONS:
        return MediaKind.IMAGE
    if suffix in VIDEO_EXTENSIONS:
        return MediaKind.VIDEO
    return None
