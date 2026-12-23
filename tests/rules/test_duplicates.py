"""Rule: no function body of four or more statements is duplicated in the source."""

import ast
import hashlib
from collections import defaultdict

from tests.rules.source_files import SOURCE_ROOT, iter_functions, iter_python_files, parse_file, relative

MIN_DUPLICATE_STATEMENTS = 4


def body_fingerprint(function: ast.FunctionDef | ast.AsyncFunctionDef) -> str | None:
    """Fingerprint a function body, ignoring its docstring.

    Args:
        function: Function node.

    Returns:
        A hash of the body's structure, or ``None`` when the body is too short to matter.
    """
    body = function.body
    if body and isinstance(body[0], ast.Expr) and isinstance(body[0].value, ast.Constant):
        body = body[1:]
    if len(body) < MIN_DUPLICATE_STATEMENTS:
        return None
    dumped = "".join(ast.dump(statement) for statement in body)
    return hashlib.sha256(dumped.encode("utf-8")).hexdigest()


def test_no_duplicated_function_bodies() -> None:
    """Two functions never share the same non-trivial body."""
    seen: dict[str, list[str]] = defaultdict(list)
    for path in iter_python_files(SOURCE_ROOT):
        for function in iter_functions(parse_file(path)):
            fingerprint = body_fingerprint(function)
            if fingerprint is not None:
                seen[fingerprint].append(f"{relative(path)}:{function.name}")
    duplicates = [places for places in seen.values() if len(places) > 1]
    assert duplicates == []
