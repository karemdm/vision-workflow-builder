"""Rule: every source module has a mirror test file, and every test file mirrors a module."""

from pathlib import Path

from tests.rules.source_files import SOURCE_ROOT, TEST_ROOT, iter_python_files, relative

UNTESTED_MODULE_NAMES = frozenset({"__init__.py", "__main__.py"})
HELPER_TEST_NAMES = frozenset({"__init__.py", "conftest.py"})


def expected_test_path(module: Path) -> Path:
    """Return the mirror test path of a source module.

    Args:
        module: Path of a module under the source root.

    Returns:
        ``tests/vision_workflow_builder/<same folders>/test_<name>.py``.
    """
    relative_module = module.relative_to(SOURCE_ROOT)
    return TEST_ROOT / relative_module.parent / f"test_{relative_module.name}"


def expected_module_path(test_file: Path) -> Path:
    """Return the source module a mirror test file belongs to.

    Args:
        test_file: Path of a ``test_*.py`` file under the test root.

    Returns:
        The source module path it mirrors.
    """
    relative_test = test_file.relative_to(TEST_ROOT)
    return SOURCE_ROOT / relative_test.parent / relative_test.name.removeprefix("test_")


def test_every_module_has_a_mirror_test() -> None:
    """Each source module has ``test_<module>.py`` in the mirrored folder."""
    missing = [
        relative(module)
        for module in iter_python_files(SOURCE_ROOT)
        if module.name not in UNTESTED_MODULE_NAMES and not expected_test_path(module).exists()
    ]
    assert missing == []


def test_every_test_mirrors_a_module() -> None:
    """Each test file under the mirror root matches an existing module."""
    orphans = [
        relative(test_file)
        for test_file in iter_python_files(TEST_ROOT)
        if test_file.name not in HELPER_TEST_NAMES and not expected_module_path(test_file).exists()
    ]
    assert orphans == []
