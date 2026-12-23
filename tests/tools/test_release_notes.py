"""Tests for the release notes tool."""

from pathlib import Path

import pytest

from tools import release_notes


def write(folder: Path, name: str, text: str) -> None:
    """Write a fragment file.

    Args:
        folder: Target folder.
        name: File name.
        text: File content.
    """
    (folder / name).write_text(text, encoding="utf-8")


def test_parse_fragment_name_accepts_valid_names() -> None:
    """A ``<topic>.<type>.md`` name is split into topic and type."""
    assert release_notes.parse_fragment_name(Path("feat-x.feature.md")) == ("feat-x", "feature")
    assert release_notes.parse_fragment_name(Path("a.b.fix.md")) == ("a.b", "fix")


@pytest.mark.parametrize("name", ["README.md", "x.unknown.md", "feature.md", "x.fix.txt"])
def test_parse_fragment_name_rejects_invalid_names(name: str) -> None:
    """Unknown types, missing topics and other suffixes are ignored."""
    assert release_notes.parse_fragment_name(Path(name)) is None


def test_collect_and_render(tmp_path: Path) -> None:
    """Fragments are grouped by type and rendered in a fixed section order."""
    write(tmp_path, "b.fix.md", "Fix the thing\n")
    write(tmp_path, "a.feature.md", "Add a thing\nsecond line")
    write(tmp_path, "empty.docs.md", "  \n")
    write(tmp_path, "README.md", "ignored")
    notes = release_notes.render_notes("v1.2.3", release_notes.collect_fragments(tmp_path))
    assert notes.startswith("# v1.2.3")
    assert notes.index("## Features") < notes.index("## Fixes")
    assert "- Add a thing\n  second line" in notes
    assert "Documentation" not in notes


def test_render_without_fragments() -> None:
    """An empty release says so instead of printing empty sections."""
    notes = release_notes.render_notes("v0.0.1", {})
    assert "No user-visible changes." in notes


def test_main_writes_stdout_and_file(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    """The command prints to stdout or writes the requested file."""
    write(tmp_path, "x.change.md", "Changed")
    assert release_notes.main(["v1", "--changes-dir", str(tmp_path)]) == 0
    assert "## Changes" in capsys.readouterr().out
    target = tmp_path / "out.txt"
    assert release_notes.main(["v1", "--changes-dir", str(tmp_path), "--output", str(target)]) == 0
    assert "- Changed" in target.read_text(encoding="utf-8")
