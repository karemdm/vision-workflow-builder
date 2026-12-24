"""Helpers of the data import worker: list and hash images, record what was skipped and why.

Runs inside the worker process, so it imports no server code (only ``workers`` and the pure ``media``
library). Image decoding follows ``media.probe``: a file that Pillow cannot read is reported, not fatal.
"""

import hashlib
import os
import re
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from PIL import Image, ImageOps, UnidentifiedImageError

from vision_workflow_builder.media.formats import MediaKind, classify_path
from vision_workflow_builder.media.similarity import dhash

HASH_CHUNK_SIZE = 1024 * 1024
MAX_SOURCE_NAME = 500
READ_ERRORS = (OSError, UnidentifiedImageError, SyntaxError, ValueError, Image.DecompressionBombError)
NATURAL_PARTS = re.compile(r"(\d+)")


@dataclass
class ImportBatch:
    """What a worker collected before it writes the manifest.

    Attributes:
        items: One entry per usable image or frame, in task order (see ``item_entry``).
        hashes: Perceptual hash of each item, aligned with ``items``.
        skipped: Files that were left out, each ``{"path", "reason", "detail"}``.
        video: Description of the source video, or ``None`` for a folder of images.
    """

    items: list[dict[str, Any]] = field(default_factory=list)
    hashes: list[int] = field(default_factory=list)
    skipped: list[dict[str, str]] = field(default_factory=list)
    video: dict[str, Any] | None = None

    def skip(self, path: Path | str, reason: str, detail: str = "") -> None:
        """Record a file that was left out.

        Args:
            path: The file.
            reason: Stable code, for example ``corrupt`` or ``unsupported``.
            detail: Short technical detail.
        """
        self.skipped.append({"path": str(path), "reason": reason, "detail": detail})


def sha256_file(path: Path) -> tuple[str, int]:
    """Hash a file in chunks.

    Args:
        path: File to read.

    Returns:
        The SHA-256 hex digest and the size in bytes.
    """
    hasher = hashlib.sha256()
    size = 0
    with path.open("rb") as handle:
        while chunk := handle.read(HASH_CHUNK_SIZE):
            hasher.update(chunk)
            size += len(chunk)
    return hasher.hexdigest(), size


def natural_key(text: str) -> list[tuple[int, int | str]]:
    """Build a sort key that orders ``img2`` before ``img10``.

    Args:
        text: Path text.

    Returns:
        A key that compares digit runs as numbers and the rest case-insensitively.
    """
    return [(0, int(part)) if part.isdigit() else (1, part.lower()) for part in NATURAL_PARTS.split(text)]


def list_folder(
    folder: Path, recursive: bool, batch: ImportBatch, should_stop: Callable[[], bool] | None = None
) -> list[Path]:
    """List the image files of a folder in natural order.

    Hidden files and folders (names starting with a dot) are ignored. Other files are reported as
    skipped: videos and unknown formats alike, because a folder task holds images only.

    Args:
        folder: Folder to scan.
        recursive: Whether to descend into sub-folders.
        batch: Receives the skipped files.
        should_stop: Asked before each folder and file; when it returns ``True`` the scan ends and
            the files found so far are returned (the preview uses it to bound the scan).

    Returns:
        The image paths.
    """
    images: list[Path] = []
    stopped = False
    for directory, subfolders, files in os.walk(folder):
        subfolders[:] = [name for name in subfolders if recursive and not name.startswith(".")]
        for name in files:
            stopped = should_stop is not None and should_stop()
            if stopped:
                break
            if name.startswith("."):
                continue
            path = Path(directory) / name
            if classify_path(path) is MediaKind.IMAGE:
                images.append(path)
            else:
                batch.skip(path, "unsupported", "not an image format the import accepts")
        if stopped or (should_stop is not None and should_stop()):
            break
    images.sort(key=lambda path: natural_key(path.relative_to(folder).as_posix()))
    return images


def hash_image(path: Path) -> int:
    """Compute the perceptual hash of an image as people see it (EXIF orientation applied).

    Args:
        path: Image file.

    Returns:
        The 64-bit difference hash.

    Raises:
        OSError: When the file cannot be read or decoded (the error types of Pillow are normalised).
    """
    try:
        with Image.open(path) as image:
            image.load()
            return dhash(ImageOps.exif_transpose(image))
    except READ_ERRORS as error:
        raise OSError(str(error)) from error


def item_entry(
    path: Path,
    digest: str,
    size_bytes: int,
    source_name: str,
    *,
    staged: bool,
    source_path: str | None = None,
    frame_index: int | None = None,
    timestamp_seconds: float | None = None,
) -> dict[str, Any]:
    """Describe one item of the manifest.

    Args:
        path: File whose bytes become the blob (the original, or a staged frame).
        digest: SHA-256 of that file.
        size_bytes: Its size.
        source_name: Name shown to people, at most 500 characters.
        staged: Whether the file lives in the activity folder and is deleted after the import.
        source_path: Original path of an image; ``None`` for frames.
        frame_index: Index of the decoded frame, for video frames.
        timestamp_seconds: Time of the frame in the video.

    Returns:
        The manifest entry.
    """
    return {
        "path": str(path),
        "staged": staged,
        "sha256": digest,
        "size_bytes": size_bytes,
        "source_name": source_name[-MAX_SOURCE_NAME:],
        "source_path": source_path,
        "frame_index": frame_index,
        "timestamp_seconds": timestamp_seconds,
    }
