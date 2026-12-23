"""Tests for vision_workflow_builder.activities.errors."""

from vision_workflow_builder.activities.errors import ActivityError, ActivityErrorCode, ProtocolError


def test_activity_error_keeps_code_and_message() -> None:
    """The code and message are available and appear in the text."""
    error = ActivityError(ActivityErrorCode.NOT_FOUND, "missing")
    assert error.code is ActivityErrorCode.NOT_FOUND
    assert error.message == "missing"
    assert str(error) == "activity_not_found: missing"


def test_protocol_error_has_protocol_code() -> None:
    """Protocol errors are activity errors with the protocol code."""
    error = ProtocolError("bad line")
    assert isinstance(error, ActivityError)
    assert error.code is ActivityErrorCode.PROTOCOL
