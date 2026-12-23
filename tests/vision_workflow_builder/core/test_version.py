"""Tests for vision_workflow_builder.core.version."""

from vision_workflow_builder.core.version import UNKNOWN_VERSION, resolve_version


def test_resolve_version_of_missing_distribution_is_unknown() -> None:
    """A distribution that is not installed reports the unknown version."""
    assert resolve_version("vwb-distribution-that-does-not-exist") == UNKNOWN_VERSION


def test_resolve_version_of_installed_distribution() -> None:
    """An installed distribution reports a real version."""
    assert resolve_version("pytest") != UNKNOWN_VERSION
