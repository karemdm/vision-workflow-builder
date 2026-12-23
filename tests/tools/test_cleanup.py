"""Tests for the cleanup tool."""

from pathlib import Path

import pytest

from tools import cleanup


def make_repo(root: Path) -> None:
    """Create a fake repository with artefacts and protected folders.

    Args:
        root: Folder to populate.
    """
    for folder in (
        ".git/__pycache__",
        ".venv/lib/__pycache__",
        "src/pkg/__pycache__",
        ".pytest_cache",
        ".mypy_cache",
        ".ruff_cache",
        "dist",
        "build",
        "frontend/coverage",
        "frontend/node_modules/dep/__pycache__",
    ):
        (root / folder).mkdir(parents=True)
    for file in (".coverage", ".coverage.host.1", "coverage.xml", "src/pkg/keep.py"):
        (root / file).write_text("x", encoding="utf-8")


def test_clean_removes_artefacts_only(tmp_path: Path) -> None:
    """Caches and outputs go away; sources, .git, the venv and node_modules stay."""
    make_repo(tmp_path)
    removed = cleanup.clean(tmp_path)
    assert len(removed) == 10
    assert not (tmp_path / "src/pkg/__pycache__").exists()
    assert not (tmp_path / ".coverage.host.1").exists()
    assert (tmp_path / "src/pkg/keep.py").exists()
    assert (tmp_path / ".git/__pycache__").exists()
    assert (tmp_path / ".venv/lib/__pycache__").exists()
    assert (tmp_path / "frontend/node_modules/dep").exists()


def test_dry_run_deletes_nothing(tmp_path: Path) -> None:
    """A dry run lists targets without touching them."""
    make_repo(tmp_path)
    removed = cleanup.clean(tmp_path, dry_run=True)
    assert removed
    assert all(path.exists() for path in removed)


def test_node_modules_only_on_request(tmp_path: Path) -> None:
    """node_modules is removed only with the explicit option."""
    make_repo(tmp_path)
    cleanup.clean(tmp_path, include_node_modules=True)
    assert not (tmp_path / "frontend/node_modules").exists()


def test_refuses_non_repository(tmp_path: Path) -> None:
    """A folder without .git is rejected."""
    with pytest.raises(ValueError, match="not a repository"):
        cleanup.clean(tmp_path)


def test_symlink_outside_repo_is_not_followed(tmp_path: Path) -> None:
    """A cache link pointing outside the repository leaves the target intact."""
    repo = tmp_path / "repo"
    outside = tmp_path / "outside"
    (repo / ".git").mkdir(parents=True)
    outside.mkdir()
    (outside / "data.txt").write_text("keep", encoding="utf-8")
    try:
        (repo / "dist").symlink_to(outside, target_is_directory=True)
    except OSError:
        pytest.skip("symlinks not permitted")
    assert cleanup.clean(repo) == []
    assert (outside / "data.txt").exists()


def test_main_dry_run_and_error(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    """The command reports targets and returns 2 outside a repository."""
    assert cleanup.main(["--root", str(tmp_path)]) == 2
    make_repo(tmp_path)
    assert cleanup.main(["--root", str(tmp_path), "--dry-run"]) == 0
    assert "would remove" in capsys.readouterr().out
