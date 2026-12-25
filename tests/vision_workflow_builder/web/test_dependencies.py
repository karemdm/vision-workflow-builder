"""Tests for vision_workflow_builder.web.dependencies."""

from types import SimpleNamespace

import pytest
from fastapi import Request

from vision_workflow_builder.core.config import Settings
from vision_workflow_builder.core.errors import AppError
from vision_workflow_builder.web.app import create_app
from vision_workflow_builder.web.dependencies import (
    SERVICE_UNAVAILABLE,
    get_activity_runner,
    get_activity_store,
    get_blob_store,
    get_broker,
    get_runtime,
    get_settings,
)


def test_dependencies_read_app_state() -> None:
    """Dependencies return the objects stored on the application."""
    settings = Settings()
    app = create_app(settings)
    request = Request({"type": "http", "app": app, "headers": []})
    assert get_settings(request) is settings
    assert get_broker(request) is app.state.events


def test_activity_dependencies_need_a_started_runtime() -> None:
    """Without a started runtime the activity dependencies answer ``service_unavailable``."""
    app = create_app(Settings())
    request = Request({"type": "http", "app": app, "headers": []})
    for dependency in (get_runtime, get_activity_runner, get_activity_store, get_blob_store):
        with pytest.raises(AppError) as raised:
            dependency(request)
        assert raised.value.code == SERVICE_UNAVAILABLE


def test_activity_dependencies_return_runtime_parts() -> None:
    """A started runtime gives its runner, store and blob store."""
    app = create_app(Settings())
    runtime = SimpleNamespace(runner=object(), store=object(), blobs=object())
    app.state.runtime = runtime
    request = Request({"type": "http", "app": app, "headers": []})
    assert get_runtime(request) is runtime
    assert get_activity_runner(request) is runtime.runner
    assert get_activity_store(request) is runtime.store
    assert get_blob_store(request) is runtime.blobs
