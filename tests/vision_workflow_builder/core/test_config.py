"""Tests for vision_workflow_builder.core.config."""

from pathlib import Path

import pytest
from pydantic import ValidationError

from vision_workflow_builder.core.config import (
    Settings,
    default_workspace,
    detect_cloud_sync,
    load_settings,
    with_overrides,
)


def test_defaults() -> None:
    """Defaults bind to localhost and allow local hosts only."""
    settings = Settings()
    assert (settings.host, settings.port, settings.log_level) == ("127.0.0.1", 8765, "INFO")
    assert settings.workspace_dir == default_workspace()
    assert "localhost" in settings.effective_allowed_hosts


def test_environment_overrides() -> None:
    """VWB_* variables override the defaults."""
    settings = load_settings(
        {
            "VWB_WORKSPACE_DIR": "/data/ws",
            "VWB_HOST": "192.168.0.5",
            "VWB_PORT": "9000",
            "VWB_ALLOWED_HOSTS": "Example.com, [::1] ,",
            "VWB_LOG_LEVEL": "debug",
            "VWB_LOG_JSON": "yes",
            "VWB_ACCESS_LOG": "on",
        }
    )
    assert settings.workspace_dir == Path("/data/ws")
    assert settings.port == 9000
    assert settings.allowed_hosts == ("example.com", "::1")
    assert "192.168.0.5" in settings.effective_allowed_hosts
    assert settings.log_level == "DEBUG"
    assert settings.log_json is True
    assert settings.access_log is True


def test_wildcard_bind_is_not_allowed_host() -> None:
    """Binding to all interfaces does not add a wildcard host."""
    assert "0.0.0.0" not in Settings(host="0.0.0.0").effective_allowed_hosts


def test_invalid_values_are_refused() -> None:
    """Invalid port and unknown fields fail validation."""
    with pytest.raises(ValidationError):
        load_settings({"VWB_PORT": "70000"})
    with pytest.raises(ValidationError):
        Settings.model_validate({"unknown": 1})


def test_with_overrides_ignores_none() -> None:
    """Only non-None overrides are applied."""
    changed = with_overrides(Settings(), port=1234, host=None)
    assert (changed.port, changed.host) == (1234, "127.0.0.1")


@pytest.mark.parametrize(
    ("path", "provider"),
    [
        ("/home/u/Dropbox/ws", "Dropbox"),
        ("/Users/u/Library/Mobile Documents/com~apple~CloudDocs/ws", "iCloud"),
        ("/home/u/Google Drive/ws", "Google Drive"),
        ("/home/u/OneDrive - Corp/ws", "OneDrive"),
        ("/home/u/data/ws", None),
    ],
)
def test_cloud_detection_by_name(path: str, provider: str | None) -> None:
    """Provider folders are recognised by name."""
    assert detect_cloud_sync(Path(path), {}) == provider


def test_cloud_detection_by_environment(tmp_path: Path) -> None:
    """A workspace below an environment-declared sync root is flagged."""
    root = tmp_path / "Sync"
    environ = {"OneDriveCommercial": str(root)}
    assert detect_cloud_sync(root / "ws", environ) == "OneDrive"
    assert Settings(workspace_dir=root / "ws").cloud_sync_provider(environ) == "OneDrive"
    assert detect_cloud_sync(tmp_path / "ws", environ) is None
    assert detect_cloud_sync(tmp_path / "ws") is None
