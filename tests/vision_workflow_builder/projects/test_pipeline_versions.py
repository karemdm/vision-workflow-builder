"""Tests for vision_workflow_builder.projects.pipeline_versions.

The shared version rules are tested once, through the workflow configuration; these tests check the
canvas configuration: canonical form, shape and graph checks on save, and draft validation.
"""

import copy
import json
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy.orm import Session
from tests.vision_workflow_builder.conftest import FakeClock

from vision_workflow_builder.blocks._registry import PIPELINE_BLOCKS
from vision_workflow_builder.pipeline.document import document_hash, parse_document
from vision_workflow_builder.projects.errors import ProjectError
from vision_workflow_builder.projects.pipeline_versions import PipelineVersionService, document_issues
from vision_workflow_builder.projects.service import ProjectService

GOLDEN = Path(__file__).parents[2] / "fixtures" / "pipeline_document.json"
CATALOG = PIPELINE_BLOCKS.port_catalog()


def golden() -> dict[str, Any]:
    """Read the document fixture shared with the frontend.

    Returns:
        A fresh copy of the decoded document.
    """
    return copy.deepcopy(json.loads(GOLDEN.read_text(encoding="utf-8")))


def setup(session: Session, clock: FakeClock) -> tuple[PipelineVersionService, str]:
    """Create the service and a project.

    Args:
        session: Write session.
        clock: Fake clock.

    Returns:
        The service and the project id.
    """
    return PipelineVersionService(CATALOG, clock), ProjectService(clock).create(session, "P").id


def test_save_stores_the_canonical_document_and_its_hash(session: Session, clock: FakeClock) -> None:
    """A minimal document is stored with every field written; the hash covers ``ui`` too."""
    service, pid = setup(session, clock)
    minimal = {"schema_version": 1, "nodes": [{"id": "import_1", "block": "import_data@1"}]}
    view, created = service.save(session, pid, minimal, base_number=None)
    assert created and view.number == 1
    assert view.document == {
        "schema_version": 1,
        "nodes": [{"id": "import_1", "block": "import_data@1", "title": None, "params": {}, "ui": {}}],
        "edges": [],
    }
    assert view.content_hash == document_hash(parse_document(minimal))
    moved = copy.deepcopy(minimal)
    moved["nodes"][0]["ui"] = {"position": {"x": 5, "y": 0}}
    assert service.save(session, pid, moved, base_number=1)[0].number == 2


def test_an_unlinked_required_input_does_not_block_saving(session: Session, clock: FakeClock) -> None:
    """A Predict block with no items link is a draft step: it saves (running it is refused later)."""
    service, pid = setup(session, clock)
    document = golden()
    document["edges"] = []
    view, created = service.save(session, pid, document)
    assert created and view.document is not None and view.document["edges"] == []


@pytest.mark.parametrize(
    ("change", "code"),
    [
        (lambda doc: doc.update(nodes=3), "pipeline_invalid_document"),
        (lambda doc: doc.update(schema_version=9), "pipeline_schema_too_new"),
        (lambda doc: doc["nodes"][1].update(block="annotate@1"), "pipeline_unknown_block"),
        (lambda doc: doc["edges"][0]["target"].update(port="model"), "port_kind_mismatch"),
    ],
)
def test_invalid_documents_are_refused_with_their_issues(
    session: Session, clock: FakeClock, change: Any, code: str
) -> None:
    """Shape and graph problems refuse the save with ``pipeline_invalid`` and the issues."""
    service, pid = setup(session, clock)
    document = golden()
    change(document)
    with pytest.raises(ProjectError) as refused:
        service.save(session, pid, document)
    assert refused.value.code == "pipeline_invalid"
    assert [issue["code"] for issue in refused.value.params["issues"]] == [code]
    assert service.list_versions(session, pid).total == 0


@pytest.mark.parametrize(
    ("document", "codes"),
    [
        (golden(), []),
        ([], ["pipeline_invalid_document"]),
        ({"schema_version": 1, "nodes": [{"id": "x", "block": "nope@1"}]}, ["pipeline_unknown_block"]),
    ],
)
def test_document_issues_report_shape_then_graph(document: object, codes: list[str]) -> None:
    """A non-object or misshapen document gives shape issues; a readable one its graph issues."""
    assert [issue.code for issue in document_issues(document, CATALOG)] == codes


def test_validate_needs_a_project_and_accepts_an_archived_one(session: Session, clock: FakeClock) -> None:
    """Validation needs an existing project, accepts an archived one and saves nothing."""
    service, pid = setup(session, clock)
    ProjectService(clock).archive(session, pid)
    assert [issue.code for issue in service.validate(session, pid, {"schema_version": 1, "nodes": 1})] == [
        "pipeline_invalid_document"
    ]
    with pytest.raises(ProjectError) as missing:
        service.validate(session, "nope", golden())
    assert missing.value.code == "project_not_found"
