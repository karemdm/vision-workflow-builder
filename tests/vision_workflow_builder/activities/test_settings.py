"""Tests for vision_workflow_builder.activities.settings."""

import pytest

from vision_workflow_builder.activities.settings import DEFAULT_HEARTBEAT_TIMEOUT_SECONDS, LauncherSettings


def test_default_heartbeat_timeout_is_two_minutes() -> None:
    """The watchdog waits 120 seconds by default."""
    assert LauncherSettings().heartbeat_timeout == DEFAULT_HEARTBEAT_TIMEOUT_SECONDS == 120.0


@pytest.mark.parametrize("name", ["heartbeat_timeout", "cancel_grace", "monitor_interval", "kill_wait"])
def test_non_positive_values_are_rejected(name: str) -> None:
    """Zero is not a valid duration."""
    with pytest.raises(ValueError, match=name):
        LauncherSettings(**{name: 0})
