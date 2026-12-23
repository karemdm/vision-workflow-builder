"""Tests for vision_workflow_builder.projects.models."""

from vision_workflow_builder.projects.models import ClassSpec


def test_class_spec_defaults() -> None:
    """A spec without an id and color describes a new, uncolored class."""
    spec = ClassSpec("car")
    assert (spec.id, spec.color) == (None, None)
