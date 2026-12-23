"""Tests for vision_workflow_builder.projects.validation."""

import pytest

from vision_workflow_builder.projects.errors import ProjectError
from vision_workflow_builder.projects.validation import clean_name


def test_name_is_trimmed() -> None:
    """Surrounding spaces are removed."""
    assert clean_name("  Cars ", "project") == "Cars"


@pytest.mark.parametrize("value", ["", "   ", "x" * 201])
def test_bad_names_are_refused(value: str) -> None:
    """Empty and overlong names raise a validation error."""
    with pytest.raises(ProjectError) as caught:
        clean_name(value, "project")
    assert caught.value.code == "validation_error"
