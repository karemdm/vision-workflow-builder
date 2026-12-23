"""Rule: no function or class is defined inside a function."""

import ast

from tests.rules.source_files import SOURCE_ROOT, iter_functions, iter_python_files, parse_file, relative


def find_nested_definitions(tree: ast.Module) -> list[str]:
    """List definitions nested inside functions.

    Args:
        tree: Parsed module.

    Returns:
        ``"outer.inner (line N)"`` entries, empty when the module is clean.
    """
    found: list[str] = []
    for function in iter_functions(tree):
        for child in ast.walk(function):
            if child is not function and isinstance(
                child, ast.FunctionDef | ast.AsyncFunctionDef | ast.ClassDef
            ):
                found.append(f"{function.name}.{child.name} (line {child.lineno})")
    return found


def test_no_nested_definitions_in_source() -> None:
    """Source files define functions and classes only at module or class level."""
    offenders = [
        f"{relative(path)}: {entry}"
        for path in iter_python_files(SOURCE_ROOT)
        for entry in find_nested_definitions(parse_file(path))
    ]
    assert offenders == []


def test_detector_finds_nested_function() -> None:
    """The detector reports a function defined inside another one."""
    tree = ast.parse("def outer():\n    def inner():\n        return 1\n    return inner\n")
    assert find_nested_definitions(tree) == ["outer.inner (line 2)"]
