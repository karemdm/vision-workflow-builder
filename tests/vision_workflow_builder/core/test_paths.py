"""Tests for vision_workflow_builder.core.paths."""

from pathlib import Path

import pytest

from vision_workflow_builder.core.errors import AppError
from vision_workflow_builder.core.paths import safe_join, to_long_path


def test_safe_join_accepts_nested_relative(tmp_path: Path) -> None:
    """Relative parts, with either separator, stay inside the base."""
    assert safe_join(tmp_path, "a", "b\\c/d.txt") == (tmp_path / "a" / "b" / "c" / "d.txt").resolve()


@pytest.mark.parametrize(
    "part",
    [
        "../x",
        "a/../../x",
        "a\\..\\x",
        "/etc/passwd",
        "\\\\server\\share",
        "C:\\Windows",
        "C:x",
        "",
        "a\x00b",
        "f:stream",
    ],
)
def test_safe_join_refuses_unsafe_parts(tmp_path: Path, part: str) -> None:
    """Traversal, absolute, drive, empty and NUL parts are refused."""
    with pytest.raises(AppError) as raised:
        safe_join(tmp_path, part)
    assert raised.value.code == "path_unsafe"


def test_safe_join_refuses_symlink_escape(tmp_path: Path) -> None:
    """A symlink pointing outside the base is refused."""
    outside = tmp_path / "outside"
    outside.mkdir()
    base = tmp_path / "base"
    base.mkdir()
    try:
        (base / "link").symlink_to(outside, target_is_directory=True)
    except OSError:
        pytest.skip("symlinks not permitted")
    with pytest.raises(AppError):
        safe_join(base, "link", "file.txt")


def test_long_path_adds_prefix_on_windows() -> None:
    """Long absolute paths get the extended prefix, short ones do not."""
    long_path = "C:\\" + "\\".join(["folder" * 5] * 10)
    assert to_long_path(long_path, windows=True) == "\\\\?\\" + long_path
    assert to_long_path("C:\\short", windows=True) == "C:\\short"


def test_long_path_unc_and_prefixed() -> None:
    """UNC paths use the UNC form and prefixed paths are unchanged."""
    unc = "\\\\server\\share\\" + "\\".join(["folder" * 5] * 10)
    assert to_long_path(unc, windows=True) == "\\\\?\\UNC\\" + unc[2:]
    assert to_long_path("\\\\?\\C:\\x", windows=True) == "\\\\?\\C:\\x"


def test_long_path_is_noop_elsewhere() -> None:
    """Other systems keep the path."""
    assert to_long_path("/a/b", windows=False) == "/a/b"
    assert to_long_path(Path("rel"), windows=None) in {"rel", str(Path("rel"))}
