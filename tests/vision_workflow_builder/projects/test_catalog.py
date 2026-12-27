"""Tests for vision_workflow_builder.projects.catalog."""

from collections.abc import Callable

import pytest
from sqlalchemy.orm import Session
from tests.vision_workflow_builder.conftest import FakeClock

from vision_workflow_builder.projects.catalog import ClassCatalog, validate_specs
from vision_workflow_builder.projects.errors import ProjectError
from vision_workflow_builder.projects.models import ClassSpec
from vision_workflow_builder.projects.service import ProjectService
from vision_workflow_builder.storage.project_tables import Project


def names(classes: list) -> list[str]:  # type: ignore[type-arg]
    """List the names of class views.

    Args:
        classes: Class views.

    Returns:
        Their names in order.
    """
    return [view.name for view in classes]


def setup(session: Session, clock: FakeClock) -> tuple[ClassCatalog, str]:
    """Create a catalog service and a project.

    Args:
        session: Session.
        clock: Fake clock.

    Returns:
        The catalog and the project id.
    """
    return ClassCatalog(clock), ProjectService(clock).create(session, "P").id


def test_create_reorder_and_keep_ids(session: Session, clock: FakeClock) -> None:
    """Ids survive renames and reordering; new entries get new ids."""
    catalog, project = setup(session, clock)
    first = catalog.update_classes(session, project, [ClassSpec("car", "#f00"), ClassSpec("bus")])
    car, bus = first
    assert (car.position, bus.position, car.color) == (0, 1, "#f00")
    second = catalog.update_classes(
        session, project, [ClassSpec("bus", id=bus.id), ClassSpec("Truck", id=car.id), ClassSpec("van")]
    )
    assert names(second) == ["bus", "Truck", "van"]
    assert [view.id for view in second[:2]] == [bus.id, car.id]
    assert second[2].id not in {car.id, bus.id}
    assert names(catalog.list_classes(session, project)) == ["bus", "Truck", "van"]


def test_names_can_be_swapped(session: Session, clock: FakeClock) -> None:
    """Swapping two names in one edit does not hit the unique index."""
    catalog, project = setup(session, clock)
    a, b = catalog.update_classes(session, project, [ClassSpec("a"), ClassSpec("b")])
    swapped = catalog.update_classes(session, project, [ClassSpec("b", id=a.id), ClassSpec("a", id=b.id)])
    assert [(view.id, view.name) for view in swapped] == [(a.id, "b"), (b.id, "a")]


def test_removed_classes_are_archived_and_can_return(session: Session, clock: FakeClock) -> None:
    """A class dropped from the catalog is archived, keeps its id, and can be restored."""
    catalog, project = setup(session, clock)
    a, b = catalog.update_classes(session, project, [ClassSpec("a"), ClassSpec("b")])
    catalog.update_classes(session, project, [ClassSpec("b", id=b.id)])
    assert names(catalog.list_classes(session, project)) == ["b"]
    listed = catalog.list_classes(session, project, include_archived=True)
    assert [(view.name, view.archived) for view in listed] == [("b", False), ("a", True)]
    reused = catalog.update_classes(session, project, [ClassSpec("a"), ClassSpec("b", id=b.id)])
    assert reused[0].id != a.id
    restored = catalog.update_classes(
        session, project, [ClassSpec("a2", id=a.id), ClassSpec("b", id=b.id), ClassSpec("a")]
    )
    assert [view.id for view in restored][:2] == [a.id, b.id]
    assert restored[0].archived is False


def test_invalid_edits_are_refused(session: Session, clock: FakeClock) -> None:
    """Unknown ids, repeated names or ids, and bad colors raise coded errors."""
    catalog, project = setup(session, clock)
    with pytest.raises(ProjectError) as unknown:
        catalog.update_classes(session, project, [ClassSpec("a", id="nope")])
    assert unknown.value.code == "class_not_found"
    with pytest.raises(ProjectError) as twice:
        catalog.update_classes(session, project, [ClassSpec("a"), ClassSpec(" A ")])
    assert twice.value.code == "class_name_taken"
    with pytest.raises(ProjectError) as color:
        validate_specs([ClassSpec("a", "x" * 17)])
    assert color.value.code == "validation_error"
    with pytest.raises(ProjectError) as same_id:
        validate_specs([ClassSpec("a", id="1"), ClassSpec("b", id="1")])
    assert same_id.value.code == "validation_error"


def test_archived_or_missing_project_is_refused(session: Session, clock: FakeClock) -> None:
    """Editing needs an active project; listing needs an existing one."""
    catalog, project = setup(session, clock)
    ProjectService(clock).archive(session, project)
    with pytest.raises(ProjectError) as archived:
        catalog.update_classes(session, project, [])
    assert archived.value.code == "project_archived"
    assert catalog.list_classes(session, project) == []
    with pytest.raises(ProjectError) as missing:
        catalog.list_classes(session, "nope")
    assert missing.value.code == "project_not_found"


def test_each_class_write_bumps_the_store_revision_once(session: Session, clock: FakeClock) -> None:
    """A catalogue change adds one to the store revision, however many classes it touches."""
    catalog, project = setup(session, clock)
    catalog.update_classes(session, project, [ClassSpec("a"), ClassSpec("b")])
    catalog.update_classes(session, project, [ClassSpec("c")])
    session.expire_all()
    assert session.get(Project, project).store_revision == 2  # type: ignore[union-attr]
    catalog.list_classes(session, project)
    assert session.get(Project, project).store_revision == 2  # type: ignore[union-attr]


@pytest.mark.parametrize(
    ("change", "bumps"),
    [
        (lambda a, b: [ClassSpec("a", "red", a), ClassSpec("b", None, b)], 0),  # identical
        (lambda a, b: [ClassSpec("a2", "red", a), ClassSpec("b", None, b)], 1),  # rename
        (lambda a, b: [ClassSpec("a", "blue", a), ClassSpec("b", None, b)], 1),  # recolour
        (lambda a, b: [ClassSpec("b", None, b), ClassSpec("a", "red", a)], 1),  # reorder
        (lambda a, b: [ClassSpec("a", "red", a)], 1),  # archive one
        (lambda a, b: [ClassSpec("a", "red", a), ClassSpec("b", None, b), ClassSpec("c")], 1),  # add
    ],
)
def test_store_revision_bumps_only_on_a_real_catalogue_change(
    session: Session, clock: FakeClock, change: Callable[[str, str], list[ClassSpec]], bumps: int
) -> None:
    """Saving the catalogue again bumps nothing unless a class, name, colour, order or the set changed."""
    catalog, project = setup(session, clock)
    first, second = catalog.update_classes(session, project, [ClassSpec("a", "red"), ClassSpec("b")])
    catalog.update_classes(session, project, change(first.id, second.id))
    session.expire_all()
    assert session.get(Project, project).store_revision == 1 + bumps  # type: ignore[union-attr]


def test_restoring_an_archived_class_is_a_change(session: Session, clock: FakeClock) -> None:
    """Archiving a class and then restoring it by id each count as a change."""
    catalog, project = setup(session, clock)
    (kept,) = catalog.update_classes(session, project, [ClassSpec("a")])
    catalog.update_classes(session, project, [])
    catalog.update_classes(session, project, [ClassSpec("a", None, kept.id)])
    session.expire_all()
    assert session.get(Project, project).store_revision == 3  # type: ignore[union-attr]
