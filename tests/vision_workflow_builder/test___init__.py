"""Tests for the vision_workflow_builder package root."""

import vision_workflow_builder


def test_package_exposes_version() -> None:
    """The package exposes a non-empty version string."""
    assert isinstance(vision_workflow_builder.__version__, str)
    assert vision_workflow_builder.__version__
