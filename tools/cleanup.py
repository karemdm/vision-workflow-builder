"""Remove regenerable build and cache artefacts from the repository."""

import argparse
import shutil
import sys
from collections.abc import Iterator, Sequence
from pathlib import Path

CACHE_DIR_NAMES = frozenset({"__pycache__", ".pytest_cache", ".mypy_cache", ".ruff_cache"})
ROOT_TARGETS = ("dist", "build", "htmlcov", "frontend/coverage", "frontend/dist")
COVERAGE_PATTERNS = (".coverage", ".coverage.*", "coverage.xml")
PROTECTED_NAMES = frozenset({".git", ".venv", "venv", "node_modules"})


def iter_targets(root: Path, include_node_modules: bool = False) -> Iterator[Path]:
    """Yield the paths that cleanup would remove.

    Args:
        root: Repository root.
        include_node_modules: Also yield ``frontend/node_modules`` when it exists.

    Yields:
        Existing files and folders inside ``root``; ``.git`` and virtual environments are never walked.
    """
    for relative in ROOT_TARGETS:
        if (root / relative).exists():
            yield root / relative
    for pattern in COVERAGE_PATTERNS:
        yield from root.glob(pattern)
    if include_node_modules and (root / "frontend" / "node_modules").exists():
        yield root / "frontend" / "node_modules"
    yield from walk_caches(root)


def walk_caches(folder: Path) -> Iterator[Path]:
    """Yield cache folders below a folder, skipping protected folders.

    Args:
        folder: Folder to search recursively.

    Yields:
        Paths of cache folders such as ``__pycache__``.
    """
    for child in sorted(folder.iterdir()):
        if child.is_symlink() or not child.is_dir() or child.name in PROTECTED_NAMES:
            continue
        if child.name in CACHE_DIR_NAMES:
            yield child
        else:
            yield from walk_caches(child)


def is_inside(path: Path, root: Path) -> bool:
    """Tell whether a path is strictly inside a root, after resolving links.

    Args:
        path: Candidate path.
        root: Folder that must contain it.

    Returns:
        ``True`` when the resolved path is below the resolved root.
    """
    return root.resolve() in path.resolve().parents


def remove_path(path: Path) -> None:
    """Delete a file, link or folder tree.

    Args:
        path: Path to delete.
    """
    if path.is_dir() and not path.is_symlink():
        shutil.rmtree(path)
    else:
        path.unlink()


def clean(root: Path, dry_run: bool = False, include_node_modules: bool = False) -> list[Path]:
    """Remove the cleanup targets of a repository.

    Args:
        root: Repository root; must contain a ``.git`` entry.
        dry_run: Only list what would be removed.
        include_node_modules: Also remove ``frontend/node_modules``.

    Returns:
        The paths removed (or that would be removed in a dry run).

    Raises:
        ValueError: When ``root`` is not a repository root.
    """
    if not (root / ".git").exists():
        raise ValueError(f"{root} is not a repository root (no .git entry)")
    removed: list[Path] = []
    for target in iter_targets(root, include_node_modules):
        if not is_inside(target, root):
            continue
        if not dry_run:
            remove_path(target)
        removed.append(target)
    return removed


def main(argv: Sequence[str] | None = None) -> int:
    """Run the cleanup command.

    Args:
        argv: Command-line arguments; defaults to ``sys.argv[1:]``.

    Returns:
        Process exit code (0 on success, 2 when run outside a repository).
    """
    parser = argparse.ArgumentParser(description="Remove caches and build outputs.")
    parser.add_argument("--dry-run", action="store_true", help="List targets without deleting")
    parser.add_argument("--node-modules", action="store_true", help="Also remove frontend/node_modules")
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1])
    args = parser.parse_args(argv)
    try:
        removed = clean(args.root, args.dry_run, args.node_modules)
    except ValueError as error:
        sys.stderr.write(f"{error}\n")
        return 2
    verb = "would remove" if args.dry_run else "removed"
    for path in removed:
        sys.stdout.write(f"{verb}: {path.relative_to(args.root)}\n")
    sys.stdout.write(f"{len(removed)} item(s) {verb.replace('would remove', 'to remove')}\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
