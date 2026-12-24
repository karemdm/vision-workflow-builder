"""Tests for vision_workflow_builder.projects.workflow_versions."""

from typing import Any

import pytest
from sqlalchemy.orm import Session
from tests.fixtures.workflow.blocks import cascade_workflow, gated_workflow, make_registry
from tests.vision_workflow_builder.conftest import FakeClock

from vision_workflow_builder.projects.errors import ProjectError
from vision_workflow_builder.projects.service import ProjectService
from vision_workflow_builder.projects.workflow_versions import WorkflowVersionService
from vision_workflow_builder.storage.pagination import InvalidPageRequestError
from vision_workflow_builder.workflow.serialization import workflow_hash, workflow_to_document


def setup(session: Session, clock: FakeClock) -> tuple[WorkflowVersionService, str]:
    """Create the service and a project.

    Args:
        session: Write session.
        clock: Fake clock.

    Returns:
        The service and the project id.
    """
    return WorkflowVersionService(clock), ProjectService(clock).create(session, "P").id


def test_save_numbers_versions_and_loads_back_identical(session: Session, clock: FakeClock) -> None:
    """Versions count 1, 2, ...; a saved document reads back with the same hash."""
    service, pid = setup(session, clock)
    first, created = service.save(session, pid, workflow_to_document(cascade_workflow()), "  first  ")
    second, _ = service.save(session, pid, workflow_to_document(gated_workflow()))
    assert created and (first.number, second.number) == (1, 2) and first.note == "first"
    assert second.note is None
    loaded = service.get(session, pid, 1)
    assert loaded == first and loaded.content_hash == workflow_hash(cascade_workflow())
    assert service.latest(session, pid) == second


def test_saving_the_latest_document_again_returns_it(session: Session, clock: FakeClock) -> None:
    """An equal document returns the latest version; an older equal one still adds a version."""
    service, pid = setup(session, clock)
    document = workflow_to_document(cascade_workflow())
    first, _ = service.save(session, pid, document, "kept")
    again, created = service.save(session, pid, document, "ignored")
    assert not created and again == first
    service.save(session, pid, workflow_to_document(gated_workflow()))
    third, created = service.save(session, pid, document)
    assert created and third.number == 3 and third.content_hash == first.content_hash


@pytest.mark.parametrize(
    ("document", "note", "field"),
    [
        ({"schema_version": 1, "nodes": "x"}, None, "document"),
        ({"nodes": []}, None, "document"),
        ({"schema_version": 1, "nodes": [], "edges": [], "x": float("nan")}, None, "document"),
        ({"schema_version": 1, "nodes": [], "edges": []}, "n" * 1001, "note"),
    ],
)
def test_invalid_input_is_refused(
    session: Session, clock: FakeClock, document: dict[str, Any], note: str | None, field: str
) -> None:
    """A document the engine rejects, or a long note, is a validation error and saves nothing."""
    service, pid = setup(session, clock)
    with pytest.raises(ProjectError) as caught:
        service.save(session, pid, document, note)
    assert caught.value.code == "validation_error" and caught.value.params["field"] == field
    assert service.list_versions(session, pid).total == 0


def test_archived_and_missing_projects(session: Session, clock: FakeClock) -> None:
    """Archived projects keep readable versions but refuse new ones; unknown ids are not found."""
    service, pid = setup(session, clock)
    document = workflow_to_document(cascade_workflow())
    service.save(session, pid, document)
    ProjectService(clock).archive(session, pid)
    with pytest.raises(ProjectError) as caught:
        service.save(session, pid, workflow_to_document(gated_workflow()))
    assert caught.value.code == "project_archived"
    assert service.get(session, pid, 1).number == 1
    for call in (lambda: service.latest(session, "nope"), lambda: service.list_versions(session, "nope")):
        with pytest.raises(ProjectError) as missing:
            call()
        assert missing.value.code == "project_not_found"


def test_missing_versions(session: Session, clock: FakeClock) -> None:
    """Reading a number that does not exist, or the latest of an empty project, is not found."""
    service, pid = setup(session, clock)
    for call in (lambda: service.latest(session, pid), lambda: service.get(session, pid, 7)):
        with pytest.raises(ProjectError) as caught:
            call()
        assert caught.value.code == "workflow_version_not_found"


def test_listing_pages_without_documents(session: Session, clock: FakeClock) -> None:
    """Summaries come newest first, page by cursor and carry no document."""
    service, pid = setup(session, clock)
    for workflow in (cascade_workflow(), gated_workflow()):
        service.save(session, pid, workflow_to_document(workflow))
    first = service.list_versions(session, pid, limit=1)
    assert [item.number for item in first.items] == [2] and first.total == 2
    assert first.items[0].document is None and first.next_cursor is not None
    rest = service.list_versions(session, pid, limit=1, cursor=first.next_cursor)
    assert [item.number for item in rest.items] == [1] and rest.next_cursor is None
    ascending = service.list_versions(session, pid, sort="created_at", descending=False)
    assert [item.number for item in ascending.items] == [1, 2]
    with pytest.raises(InvalidPageRequestError):
        service.list_versions(session, pid, sort="note")


@pytest.mark.parametrize(
    ("saved", "base_number", "conflict"),
    [(0, None, False), (0, 1, True), (2, None, True), (2, 1, True), (2, 2, False)],
)
def test_base_number_must_be_the_latest(
    session: Session, clock: FakeClock, saved: int, base_number: int | None, conflict: bool
) -> None:
    """The save is refused unless ``base_number`` is the latest number (``None`` for no version)."""
    service, pid = setup(session, clock)
    for workflow in (cascade_workflow(), gated_workflow())[:saved]:
        service.save(session, pid, workflow_to_document(workflow))
    document = workflow_to_document(cascade_workflow() if saved == 0 else gated_workflow("car"))
    if not conflict:
        assert service.save(session, pid, document, base_number=base_number)[1]
        return
    with pytest.raises(ProjectError) as caught:
        service.save(session, pid, document, base_number=base_number)
    assert caught.value.code == "workflow_version_conflict"
    assert caught.value.params == {
        "project_id": pid,
        "base_number": base_number,
        "latest_number": saved or None,
    }
    assert service.list_versions(session, pid).total == saved


def test_registry_refuses_a_graph_with_issues(session: Session, clock: FakeClock) -> None:
    """With a registry, unknown classes are refused with the issues; without it the document is stored."""
    service, pid = setup(session, clock)
    document = workflow_to_document(cascade_workflow())
    with pytest.raises(ProjectError) as caught:
        service.save(session, pid, document, registry=make_registry())
    assert caught.value.code == "workflow_invalid"
    issues = caught.value.params["issues"]
    assert issues and set(issues[0]) == {"code", "message", "node_id", "edge_id", "port", "params"}
    assert service.list_versions(session, pid).total == 0
    assert service.save(session, pid, document)[1]
