"""Rule: functions document their arguments and return values."""

import ast

from tests.rules.source_files import SOURCE_ROOT, iter_functions, iter_python_files, parse_file, relative

IMPLICIT_ARGUMENTS = frozenset({"self", "cls"})


def documented_argument_names(function: ast.FunctionDef | ast.AsyncFunctionDef) -> list[str]:
    """List the arguments a docstring must describe.

    Args:
        function: Function node.

    Returns:
        Argument names other than ``self`` and ``cls``.
    """
    arguments = function.args
    every = [*arguments.posonlyargs, *arguments.args, *arguments.kwonlyargs]
    every += [item for item in (arguments.vararg, arguments.kwarg) if item is not None]
    return [item.arg for item in every if item.arg not in IMPLICIT_ARGUMENTS]


def returns_value(function: ast.FunctionDef | ast.AsyncFunctionDef) -> bool:
    """Tell whether a function is annotated as returning something other than ``None``.

    Args:
        function: Function node.

    Returns:
        ``True`` when the return annotation exists and is not ``None``.
    """
    annotation = function.returns
    return annotation is not None and not (isinstance(annotation, ast.Constant) and annotation.value is None)


def docstring_problems(function: ast.FunctionDef | ast.AsyncFunctionDef) -> list[str]:
    """Describe what a function's docstring is missing.

    Args:
        function: Function node.

    Returns:
        Problems found, empty when the docstring is complete.
    """
    docstring = ast.get_docstring(function)
    if docstring is None:
        return ["no docstring"]
    problems: list[str] = []
    if documented_argument_names(function) and "Args:" not in docstring:
        problems.append("missing Args:")
    if returns_value(function) and "Returns:" not in docstring and "Yields:" not in docstring:
        problems.append("missing Returns:")
    return problems


def test_source_functions_have_complete_docstrings() -> None:
    """Every source function has a docstring with Args and Returns when relevant."""
    offenders = [
        f"{relative(path)}: {function.name}: {', '.join(problems)}"
        for path in iter_python_files(SOURCE_ROOT)
        for function in iter_functions(parse_file(path))
        if (problems := docstring_problems(function))
    ]
    assert offenders == []


def test_missing_sections_are_reported() -> None:
    """A docstring without sections is reported for a function with arguments and a result."""
    tree = ast.parse('def add(a: int) -> int:\n    """Add."""\n    return a\n')
    function = next(iter_functions(tree))
    assert docstring_problems(function) == ["missing Args:", "missing Returns:"]
