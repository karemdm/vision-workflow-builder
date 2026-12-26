"""Tests for vision_workflow_builder.workers.file_retry."""

import os
from pathlib import Path

import pytest

from vision_workflow_builder.workers import file_retry


def lock_replace(monkeypatch: pytest.MonkeyPatch, failures: int) -> list[int]:
    """Make ``os.replace`` raise ``PermissionError`` a number of times, then work.

    Args:
        monkeypatch: Pytest monkeypatch.
        failures: Calls that fail before one succeeds.

    Returns:
        A one-item list that counts the calls.
    """
    calls = [0]
    real = os.replace

    def flaky(source: str | Path, target: str | Path) -> None:
        calls[0] += 1
        if calls[0] <= failures:
            raise PermissionError("held open")
        real(source, target)

    monkeypatch.setattr(file_retry.os, "replace", flaky)
    return calls


def test_replace_retries_while_the_target_is_held_open(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A few transient locks are waited out; the content is replaced."""
    target = tmp_path / "t.txt"
    target.write_text("old", encoding="utf-8")
    source = tmp_path / "s.txt"
    source.write_text("new", encoding="utf-8")
    calls = lock_replace(monkeypatch, 3)
    file_retry.replace_with_retry(source, target, delay=0.0001)
    assert calls[0] == 4 and target.read_text(encoding="utf-8") == "new"


def test_replace_gives_up_after_the_last_attempt(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """A target that stays locked raises PermissionError after a bounded number of tries."""
    calls = lock_replace(monkeypatch, 100)
    with pytest.raises(PermissionError):
        file_retry.replace_with_retry(tmp_path / "s", tmp_path / "t", delay=0.0001)
    assert calls[0] == file_retry.RETRY_ATTEMPTS


def test_read_retries_a_transient_lock_and_not_a_missing_file(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """PermissionError is retried (then raised when permanent); a missing file is raised at once."""
    path = tmp_path / "r.txt"
    path.write_text("data", encoding="utf-8")
    real = Path.read_text
    calls = [0]

    def flaky(self: Path, encoding: str | None = None, errors: str | None = None) -> str:
        calls[0] += 1
        if calls[0] <= 2 or calls[0] > 100:
            raise PermissionError("replacing")
        return real(self, encoding=encoding, errors=errors)

    monkeypatch.setattr(Path, "read_text", flaky)
    assert file_retry.read_text_with_retry(path, delay=0.0001) == "data" and calls[0] == 3
    calls[0] = 101
    with pytest.raises(PermissionError):
        file_retry.read_text_with_retry(path, delay=0.0001)
    monkeypatch.setattr(Path, "read_text", real)
    with pytest.raises(FileNotFoundError):
        file_retry.read_text_with_retry(tmp_path / "none.txt")
