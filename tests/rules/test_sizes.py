"""Rule: files and functions stay small."""

from tests.rules.source_files import (
    REPO_ROOT,
    SOURCE_ROOT,
    iter_functions,
    iter_python_files,
    parse_file,
    relative,
)

MAX_FILE_LINES = 1500
MAX_FUNCTION_LINES = 150


def test_python_files_are_short() -> None:
    """No Python file (source or test) exceeds the line limit."""
    roots = (SOURCE_ROOT, REPO_ROOT / "tests")
    offenders = [
        f"{relative(path)}: {count} lines"
        for root in roots
        for path in iter_python_files(root)
        if (count := len(path.read_text(encoding="utf-8").splitlines())) > MAX_FILE_LINES
    ]
    assert offenders == []


def test_functions_are_short() -> None:
    """No source function exceeds the line limit."""
    offenders = [
        f"{relative(path)}: {function.name} has {length} lines"
        for path in iter_python_files(SOURCE_ROOT)
        for function in iter_functions(parse_file(path))
        if (length := (function.end_lineno or function.lineno) - function.lineno + 1) > MAX_FUNCTION_LINES
    ]
    assert offenders == []
