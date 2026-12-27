"""Tests for vision_workflow_builder.projects.validation."""

import pytest

from vision_workflow_builder.projects.errors import ProjectError
from vision_workflow_builder.projects.validation import clean_description, clean_name


def test_name_is_trimmed() -> None:
    """Surrounding spaces are removed."""
    assert clean_name("  Cars ", "project") == "Cars"


@pytest.mark.parametrize("value", ["", "   ", "x" * 201])
def test_bad_names_are_refused(value: str) -> None:
    """Empty and overlong names raise a validation error."""
    with pytest.raises(ProjectError) as caught:
        clean_name(value, "project")
    assert caught.value.code == "validation_error"


@pytest.mark.parametrize(
    ("value", "expected"), [(None, None), ("  ", None), ("  Notes ", "Notes"), ("x" * 2000, "x" * 2000)]
)
def test_description_is_trimmed_and_blank_means_none(value: str | None, expected: str | None) -> None:
    """A description is trimmed; a missing or blank one is ``None``."""
    assert clean_description(value) == expected


def test_overlong_description_is_refused() -> None:
    """A description over the limit raises a validation error."""
    with pytest.raises(ProjectError) as caught:
        clean_description("x" * 2001)
    assert caught.value.code == "validation_error" and caught.value.params == {
        "field": "description",
        "max": 2000,
    }
