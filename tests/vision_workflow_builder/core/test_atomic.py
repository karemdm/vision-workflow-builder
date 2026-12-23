"""Tests for vision_workflow_builder.core.atomic."""

import os
import sys
from pathlib import Path

import pytest

from vision_workflow_builder.core import atomic
from vision_workflow_builder.core.atomic import atomic_write_bytes, atomic_write_text


def test_write_text_creates_parents_and_replaces(tmp_path: Path) -> None:
    """Text is written, parents are created and a rewrite replaces the content."""
    target = tmp_path / "a" / "b.txt"
    atomic_write_text(target, "one")
    atomic_write_text(target, "two")
    assert target.read_text(encoding="utf-8") == "two"
    assert [item.name for item in target.parent.iterdir()] == ["b.txt"]


def test_write_bytes(tmp_path: Path) -> None:
    """Bytes are written unchanged."""
    target = tmp_path / "x.bin"
    atomic_write_bytes(target, b"\x00\x01")
    assert target.read_bytes() == b"\x00\x01"


def test_failure_keeps_old_content_and_removes_temp(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """When the replace fails the old file stays and no temp file is left."""
    target = tmp_path / "keep.txt"
    target.write_text("old", encoding="utf-8")

    def broken_replace(source: str, destination: Path) -> None:
        raise OSError("disk")

    monkeypatch.setattr(atomic.os, "replace", broken_replace)
    with pytest.raises(OSError, match="disk"):
        atomic_write_text(target, "new")
    assert target.read_text(encoding="utf-8") == "old"
    assert sorted(os.listdir(tmp_path)) == ["keep.txt"]


@pytest.mark.skipif(sys.platform == "win32", reason="mode bits are not meaningful on Windows")
def test_file_mode_follows_the_umask(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """A new file gets the mode a plain open() would give, not the 0600 of mkstemp."""
    monkeypatch.setattr(atomic, "PROCESS_UMASK", 0o027)
    target = tmp_path / "mode.txt"
    atomic_write_text(target, "x")
    assert target.stat().st_mode & 0o777 == 0o666 & ~0o027


@pytest.mark.skipif(sys.platform == "win32", reason="Windows keeps only the write bits of the umask")
def test_read_umask_restores_the_umask() -> None:
    """Reading the umask returns it and leaves it unchanged."""
    previous = os.umask(0o027)
    try:
        assert atomic.read_umask() == 0o027
        assert os.umask(0o027) == 0o027
    finally:
        os.umask(previous)
