"""Helpers shared by the rule tests: locate and parse the source files."""

import ast
from collections.abc import Iterator
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
PACKAGE_NAME = "vision_workflow_builder"
SOURCE_ROOT = REPO_ROOT / "src" / PACKAGE_NAME
TEST_ROOT = REPO_ROOT / "tests" / PACKAGE_NAME
EXCLUDED_PARTS = frozenset({"__pycache__", "migrations_versions"})


def iter_python_files(root: Path) -> Iterator[Path]:
    """Yield every Python file under a folder, skipping caches and generated code.

    Args:
        root: Folder to walk.

    Yields:
        Paths of ``.py`` files, sorted for stable test output.
    """
    for path in sorted(root.rglob("*.py")):
        if not EXCLUDED_PARTS.intersection(path.parts):
            yield path


def parse_file(path: Path) -> ast.Module:
    """Parse a Python file.

    Args:
        path: File to parse.

    Returns:
        The module syntax tree.
    """
    return ast.parse(path.read_text(encoding="utf-8"), filename=str(path))


def iter_functions(tree: ast.AST) -> Iterator[ast.FunctionDef | ast.AsyncFunctionDef]:
    """Yield every function and method defined in a syntax tree.

    Args:
        tree: Syntax tree to walk.

    Yields:
        Function definition nodes.
    """
    for node in ast.walk(tree):
        if isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef):
            yield node


def relative(path: Path) -> str:
    """Return a path relative to the repository root, with forward slashes.

    Args:
        path: Absolute path inside the repository.

    Returns:
        The relative POSIX path.
    """
    return path.relative_to(REPO_ROOT).as_posix()
