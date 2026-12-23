"""Tests for vision_workflow_builder.workflow.classes."""

import pytest

from vision_workflow_builder.workflow.classes import ClassCatalog, ProjectClass
from vision_workflow_builder.workflow.errors import WorkflowError, WorkflowErrorCode


def test_catalog_lookups() -> None:
    """Classes are found by id, iterated in order and counted."""
    catalog = ClassCatalog([ProjectClass(id="c1", name="Car"), ProjectClass(id="c2", name="Bus")])
    assert "c1" in catalog
    assert "c3" not in catalog
    assert [item.id for item in catalog] == ["c1", "c2"]
    assert len(catalog) == 2
    assert catalog.ids == frozenset({"c1", "c2"})
    assert catalog.name_of("c2") == "Bus"
    assert catalog.unknown(["c3", "c1", "c3", "a"]) == ["a", "c3"]


def test_unknown_class_name_is_a_coded_error() -> None:
    """Asking the name of a missing class is refused."""
    with pytest.raises(WorkflowError) as caught:
        ClassCatalog().name_of("x")
    assert caught.value.code is WorkflowErrorCode.UNKNOWN_CLASS


@pytest.mark.parametrize(
    "classes",
    [
        [ProjectClass(id="a", name="A"), ProjectClass(id="a", name="B")],
        [ProjectClass(id="a", name="A"), ProjectClass(id="b", name="A")],
    ],
)
def test_duplicates_are_refused(classes: list[ProjectClass]) -> None:
    """Ids and names are unique in a catalog."""
    with pytest.raises(WorkflowError) as caught:
        ClassCatalog(classes)
    assert caught.value.code is WorkflowErrorCode.DUPLICATE_CLASS
