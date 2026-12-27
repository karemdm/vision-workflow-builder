"""Tests for vision_workflow_builder.projects.versioned_documents.

The numbering, equal-hash reuse, base check, listing and note rules are tested through the workflow
configuration in ``test_workflow_versions.py``; these tests check what a kind configures: its table,
noun, error codes, canonical form and validator.
"""

from typing import Any

import pytest
from sqlalchemy.orm import Session
from tests.vision_workflow_builder.conftest import FakeClock

from vision_workflow_builder.projects.errors import ProjectError, ProjectErrorCode
from vision_workflow_builder.projects.service import ProjectService
from vision_workflow_builder.projects.versioned_documents import DocumentKind, VersionedDocumentService
from vision_workflow_builder.storage.pipeline_tables import PipelineVersion
from vision_workflow_builder.workflow.hashing import hash_json


def wrap_sketch(document: object) -> tuple[dict[str, Any], str]:
    """Canonicalise a test document: wrap it and hash it.

    Args:
        document: A decoded JSON object.

    Returns:
        The document and its hash.
    """
    assert isinstance(document, dict)
    return {"sketch": document}, hash_json(document)


SKETCHES = DocumentKind(
    table=PipelineVersion,
    noun="sketch",
    not_found=ProjectErrorCode.CLASS_NOT_FOUND,
    conflict=ProjectErrorCode.PROJECT_NAME_TAKEN,
    invalid=ProjectErrorCode.CLASS_NAME_TAKEN,
    canonicalize=wrap_sketch,
)
"""A test kind with its own noun, codes and canonical form, stored in the canvas table."""


def setup(session: Session, clock: FakeClock) -> tuple[VersionedDocumentService, str]:
    """Create the service of the test kind and a project.

    Args:
        session: Write session.
        clock: Fake clock.

    Returns:
        The service and the project id.
    """
    return VersionedDocumentService(SKETCHES, clock), ProjectService(clock).create(session, "P").id


def test_saved_rows_hold_the_canonical_form_in_the_kinds_table(session: Session, clock: FakeClock) -> None:
    """The kind's canonical form and hash are stored in its table; no validator stores anything."""
    service, pid = setup(session, clock)
    view, created = service.save_document(session, pid, {"a": 1})
    assert created and view.document == {"sketch": {"a": 1}} and view.content_hash == hash_json({"a": 1})
    assert session.get(PipelineVersion, view.id) is not None


def test_errors_use_the_kinds_codes_and_noun(session: Session, clock: FakeClock) -> None:
    """Missing versions, stale bases and refused documents raise the codes the kind gives."""
    service, pid = setup(session, clock)
    with pytest.raises(ProjectError) as missing:
        service.latest(session, pid)
    assert missing.value.code == "class_not_found" and "has no sketch version" in missing.value.detail
    with pytest.raises(ProjectError) as numbered:
        service.get(session, pid, 3)
    assert numbered.value.detail.endswith("has no sketch version 3")
    service.save_document(session, pid, {"a": 1}, base_number=None)
    with pytest.raises(ProjectError) as stale:
        service.save_document(session, pid, {"a": 2}, base_number=None)
    assert stale.value.code == "project_name_taken" and stale.value.params["latest_number"] == 1


def test_validator_issues_refuse_the_save(session: Session, clock: FakeClock) -> None:
    """A validator's issues are returned in the kind's invalid error and nothing is stored."""
    service, pid = setup(session, clock)
    issues = [{"code": "too_round", "message": "round"}]
    with pytest.raises(ProjectError) as refused:
        service.save_document(session, pid, {"a": 1}, validate=lambda _session, _pid, _doc: issues)
    assert refused.value.code == "class_name_taken" and refused.value.params == {"issues": issues}
    assert "the sketch has 1 issue(s)" in refused.value.detail
    assert service.list_versions(session, pid).total == 0
