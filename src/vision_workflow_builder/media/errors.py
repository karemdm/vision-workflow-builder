"""Typed errors raised when a media file cannot be used."""

from enum import StrEnum
from pathlib import Path


class MediaErrorCode(StrEnum):
    """Machine-readable reason a media file was rejected."""

    NOT_FOUND = "not_found"
    UNSUPPORTED = "unsupported"
    CORRUPT = "corrupt"
    NO_VIDEO_STREAM = "no_video_stream"
    INVALID_ARGUMENT = "invalid_argument"


class MediaError(Exception):
    """A media file is missing, unsupported or cannot be decoded.

    Attributes:
        code: Machine-readable reason.
        path: File the error refers to, when there is one.
    """

    def __init__(self, code: MediaErrorCode, message: str, path: Path | None = None) -> None:
        """Create the error.

        Args:
            code: Machine-readable reason.
            message: Human-readable explanation.
            path: File the error refers to.
        """
        super().__init__(message)
        self.code = code
        self.path = path
