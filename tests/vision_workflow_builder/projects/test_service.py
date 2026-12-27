"""Tests for vision_workflow_builder.projects.service."""

import pytest
from sqlalchemy.orm import Session
from tests.vision_workflow_builder.conftest import FakeClock

from vision_workflow_builder.projects.errors import ProjectError
from vision_workflow_builder.projects.service import UNSET, ProjectService, load_active_project
from vision_workflow_builder.storage.pagination import InvalidPageRequestError
from vision_workflow_builder.storage.project_tables import Project


def make_service(clock: FakeClock) -> ProjectService:
    """Build a service on the fake clock.

    Args:
        clock: Fake clock.

    Returns:
        The service.
    """
    return ProjectService(clock)


def test_create_and_get(session: Session, clock: FakeClock) -> None:
    """A created project can be read back with its timestamps."""
    service = make_service(clock)
    created = service.create(session, "  Road signs ")
    assert created.name == "Road signs"
    assert (created.archived, created.created_at == created.updated_at) == (False, True)
    assert service.get(session, created.id) == created


def test_duplicate_active_names_are_refused(session: Session, clock: FakeClock) -> None:
    """Two active projects cannot share a name."""
    service = make_service(clock)
    service.create(session, "A")
    with pytest.raises(ProjectError) as caught:
        service.create(session, "A")
    assert caught.value.code == "project_name_taken"


def test_rename_updates_timestamp_and_checks_name(session: Session, clock: FakeClock) -> None:
    """Rename changes the name and updated_at; renaming onto another project fails."""
    service = make_service(clock)
    first = service.create(session, "A")
    service.create(session, "B")
    renamed = service.update(session, first.id, "C")
    assert renamed.name == "C"
    assert renamed.updated_at > first.updated_at
    assert service.update(session, first.id, "C").name == "C"
    with pytest.raises(ProjectError) as caught:
        service.update(session, first.id, "B")
    assert caught.value.code == "project_name_taken"


def test_archive_frees_the_name_and_blocks_edits(session: Session, clock: FakeClock) -> None:
    """An archived project keeps its data, frees its name, and cannot be renamed."""
    service = make_service(clock)
    project = service.create(session, "A")
    archived = service.archive(session, project.id)
    again = service.archive(session, project.id)
    assert archived.archived and again == archived
    assert service.create(session, "A").id != project.id
    with pytest.raises(ProjectError) as caught:
        service.update(session, project.id, "Z")
    assert caught.value.code == "project_archived"
    with pytest.raises(ProjectError) as clash:
        service.unarchive(session, project.id)
    assert clash.value.code == "project_name_taken"


def test_unarchive_restores_the_project(session: Session, clock: FakeClock) -> None:
    """Unarchiving makes the project active again, idempotently."""
    service = make_service(clock)
    project = service.create(session, "A")
    service.archive(session, project.id)
    assert service.unarchive(session, project.id).archived is False
    assert service.unarchive(session, project.id).archived is False


def test_missing_project_raises_not_found(session: Session, clock: FakeClock) -> None:
    """Unknown ids raise coded errors."""
    service = make_service(clock)
    for call in (service.get, service.archive, service.unarchive):
        with pytest.raises(ProjectError) as caught:
            call(session, "nope")
        assert caught.value.code == "project_not_found"
    with pytest.raises(ProjectError):
        load_active_project(session, "nope")


def test_list_filters_archived_and_paginates(session: Session, clock: FakeClock) -> None:
    """Listing hides archived projects by default and follows cursors."""
    service = make_service(clock)
    ids = [service.create(session, f"P{index}").id for index in range(5)]
    service.archive(session, ids[1])
    first = service.list_projects(session, limit=2)
    assert [item.name for item in first.items] == ["P0", "P2"]
    assert first.total == 4 and first.next_cursor is not None
    second = service.list_projects(session, limit=2, cursor=first.next_cursor)
    assert [item.name for item in second.items] == ["P3", "P4"]
    assert second.next_cursor is None
    everything = service.list_projects(session, include_archived=True, sort="name", descending=True)
    assert [item.name for item in everything.items] == ["P4", "P3", "P2", "P1", "P0"]
    with pytest.raises(InvalidPageRequestError):
        service.list_projects(session, sort="id")


def test_names_differ_only_by_case_are_refused(session: Session, clock: FakeClock) -> None:
    """Project names are unique ignoring case, like class names."""
    service = make_service(clock)
    service.create(session, "Parts")
    with pytest.raises(ProjectError) as caught:
        service.create(session, "PARTS")
    assert caught.value.code == "project_name_taken"


def test_description_is_saved_changed_kept_and_cleared(session: Session, clock: FakeClock) -> None:
    """Create trims the description; update changes it, keeps it when left out and clears it with blank."""
    service = make_service(clock)
    created = service.create(session, "A", " Street scenes ")
    assert created.description == "Street scenes"
    assert service.update(session, created.id, "B").description == "Street scenes"
    assert service.update(session, created.id, description=UNSET).name == "B"
    assert service.update(session, created.id, description="New").description == "New"
    assert service.update(session, created.id, description=None).description is None
    assert service.create(session, "C").description is None
    with pytest.raises(ProjectError) as caught:
        service.update(session, created.id, description="x" * 2001)
    assert caught.value.code == "validation_error"


def test_trashed_project_frees_its_name_and_leaves_the_list(session: Session, clock: FakeClock) -> None:
    """A trashed project is not listed, cannot be changed, and its name can be used again."""
    service = make_service(clock)
    project = service.create(session, "A")
    session.get(Project, project.id).deleted_at = clock()  # type: ignore[union-attr]
    session.flush()
    again = service.create(session, "a")
    assert [item.id for item in service.list_projects(session, include_archived=True).items] == [again.id]
    with pytest.raises(ProjectError) as caught:
        load_active_project(session, project.id)
    assert (caught.value.code, caught.value.params) == (
        "project_not_found",
        {"project_id": project.id, "in_trash": True},
    )
