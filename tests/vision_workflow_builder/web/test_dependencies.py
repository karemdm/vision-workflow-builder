"""Tests for vision_workflow_builder.web.dependencies."""

from fastapi import Request

from vision_workflow_builder.core.config import Settings
from vision_workflow_builder.web.app import create_app
from vision_workflow_builder.web.dependencies import get_broker, get_settings


def test_dependencies_read_app_state() -> None:
    """Dependencies return the objects stored on the application."""
    settings = Settings()
    app = create_app(settings)
    request = Request({"type": "http", "app": app, "headers": []})
    assert get_settings(request) is settings
    assert get_broker(request) is app.state.events
