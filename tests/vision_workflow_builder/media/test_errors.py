"""Tests for vision_workflow_builder.media.errors."""

from pathlib import Path

from vision_workflow_builder.media.errors import MediaError, MediaErrorCode


def test_error_carries_code_message_and_path() -> None:
    """The error exposes its code and path and prints its message."""
    error = MediaError(MediaErrorCode.CORRUPT, "bad file", Path("x.png"))
    assert error.code is MediaErrorCode.CORRUPT
    assert error.path == Path("x.png")
    assert str(error) == "bad file"


def test_path_is_optional() -> None:
    """An error without a file has no path."""
    assert MediaError(MediaErrorCode.INVALID_ARGUMENT, "oops").path is None
