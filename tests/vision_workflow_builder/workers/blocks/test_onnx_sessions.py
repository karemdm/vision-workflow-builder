"""Tests for vision_workflow_builder.workers.blocks.onnx_sessions."""

from pathlib import Path

import pytest
from tests.fixtures.models.onnx_builder import detector_model

from vision_workflow_builder.workers.blocks.onnx_sessions import (
    CPU_PROVIDER,
    ModelLoadError,
    SessionCache,
    execution_providers,
    open_session,
)


def test_providers_are_cpu_only() -> None:
    """The CPU provider is the only choice until GPU support (#18)."""
    assert execution_providers() == [CPU_PROVIDER]


def test_open_session_runs_a_model_and_refuses_a_broken_one(tmp_path: Path) -> None:
    """A valid file opens on the CPU; an unknown operator is a ``ModelLoadError``."""
    good, bad = tmp_path / "good.onnx", tmp_path / "bad.onnx"
    good.write_bytes(detector_model([(32, 32, 8, 8, 0, 0.9)], 1))
    bad.write_bytes(detector_model([(32, 32, 8, 8, 0, 0.9)], 1, op_type="NoSuchOperator"))
    session = open_session(str(good))
    assert session.get_providers() == [CPU_PROVIDER]
    assert [item.name for item in session.get_inputs()] == ["images"]
    with pytest.raises(ModelLoadError, match="the model cannot be loaded") as caught:
        open_session(str(bad))
    assert caught.value.code == "model_load_failed"


class RecordingLoader:
    """Session loader that records the paths it opens and fails for ``bad``."""

    def __init__(self) -> None:
        """Start with no path opened."""
        self.opened: list[str] = []

    def __call__(self, path: str) -> str:
        """Open a fake session.

        Args:
            path: Model path.

        Returns:
            A fake session.

        Raises:
            ModelLoadError: For the path ``bad``.
        """
        self.opened.append(path)
        if path == "bad":
            raise ModelLoadError("broken")
        return f"session:{path}"


def test_cache_opens_each_version_once_and_keeps_nothing_on_failure() -> None:
    """A version is loaded the first time only; a failed load is retried next time."""
    loader = RecordingLoader()
    cache = SessionCache(loader)
    assert cache.get("v1", "a") == cache.get("v1", "other") == "session:a"
    assert cache.get("v2", "b") == "session:b"
    for _ in range(2):
        with pytest.raises(ModelLoadError):
            cache.get("v3", "bad")
    assert loader.opened == ["a", "b", "bad", "bad"] and len(cache) == 2
