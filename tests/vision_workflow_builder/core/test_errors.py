"""Tests for vision_workflow_builder.core.errors."""

from vision_workflow_builder.core.errors import ERROR_STATUS, AppError, status_for


def test_app_error_defaults() -> None:
    """The detail defaults to the code and params to an empty dict."""
    error = AppError("not_found")
    assert (error.code, error.detail, error.params) == ("not_found", "not_found", {})


def test_app_error_keeps_params_and_detail() -> None:
    """Params and detail are stored."""
    error = AppError("conflict", {"id": 1}, "Clash")
    assert (error.params, error.detail, str(error)) == ({"id": 1}, "Clash", "Clash")


def test_status_table() -> None:
    """Known codes map to their status and unknown ones to 500."""
    assert status_for("label_conflict") == 409
    assert status_for("host_not_allowed") == 403
    assert status_for("something_new") == 500
    assert all(100 <= value < 600 for value in ERROR_STATUS.values())
