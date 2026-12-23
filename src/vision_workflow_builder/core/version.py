"""Resolve the installed package version."""

from importlib.metadata import PackageNotFoundError, version

DISTRIBUTION_NAME = "vision-workflow-builder"
UNKNOWN_VERSION = "0.0.0+unknown"


def resolve_version(distribution: str = DISTRIBUTION_NAME) -> str:
    """Return the version of an installed distribution.

    Args:
        distribution: Name of the distribution to look up.

    Returns:
        The version string, or ``UNKNOWN_VERSION`` when the package runs from a source tree
        that is not installed.
    """
    try:
        return version(distribution)
    except PackageNotFoundError:
        return UNKNOWN_VERSION
