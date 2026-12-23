"""Tests for vision_workflow_builder.core.atomic."""

import os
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
