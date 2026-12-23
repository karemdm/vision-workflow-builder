"""Tests of the request and response schemas of the project endpoints."""

from dataclasses import dataclass

import pytest
from pydantic import ValidationError

from vision_workflow_builder.storage.pagination import Page
from vision_workflow_builder.web.project_schemas import (
    MAX_CLASSES,
    AssigneeRequest,
    ClassesRequest,
    page_of,
)
from vision_workflow_builder.web.schemas import StrictModel


@dataclass(frozen=True)
class FakeView:
    """Service view with attributes only, like the real views."""

    name: str


class FakeResponse(StrictModel):
    """Response model of one ``FakeView``."""

    name: str


def test_page_of_converts_views_and_keeps_the_paging_fields() -> None:
    """Every view becomes a response model; cursor and totals are copied unchanged."""
    page = Page(items=[FakeView("a"), FakeView("b")], next_cursor="next", total=7, total_is_estimate=True)
    result = page_of(page, FakeResponse).model_dump()
    assert result == {
        "items": [{"name": "a"}, {"name": "b"}],
        "next_cursor": "next",
        "total": 7,
        "total_is_estimate": True,
    }


def test_class_list_is_capped_before_reaching_the_service() -> None:
    """A body with more classes than the cap is refused at validation, the cap itself is accepted."""
    entry = {"name": "c"}
    assert len(ClassesRequest.model_validate({"classes": [entry] * MAX_CLASSES}).classes) == MAX_CLASSES
    with pytest.raises(ValidationError):
        ClassesRequest.model_validate({"classes": [entry] * (MAX_CLASSES + 1)})


def test_assignee_must_be_given_even_to_clear_it() -> None:
    """``null`` clears the assignee, but leaving the field out is an error, not a silent clear."""
    assert AssigneeRequest.model_validate({"assignee": None}).assignee is None
    with pytest.raises(ValidationError):
        AssigneeRequest.model_validate({})
