"""Tests for vision_workflow_builder.projects.workflow_validation."""

from typing import Any

import pytest
from sqlalchemy.orm import Session
from tests.fixtures.workflow.blocks import make_registry
from tests.vision_workflow_builder.conftest import FakeClock

from vision_workflow_builder.projects.catalog import ClassCatalog
from vision_workflow_builder.projects.errors import ProjectError
from vision_workflow_builder.projects.models import ClassSpec
from vision_workflow_builder.projects.service import ProjectService
from vision_workflow_builder.projects.workflow_validation import WorkflowValidationService


def document(class_id: str, **changes: Any) -> dict[str, Any]:
    """Build a small document: image input, slicer and a detector on one class.

    Args:
        class_id: Class the detector uses.
        **changes: Top-level keys to replace.

    Returns:
        The document.
    """
    base: dict[str, Any] = {
        "schema_version": 1,
        "nodes": [
            {"id": "in", "block": "image_input@1"},
            {"id": "slice", "block": "slice@1"},
            {"id": "det", "block": "fake_detect@1", "class_set": [class_id]},
        ],
        "edges": [
            {
                "id": "e1",
                "source": {"node": "in", "port": "image"},
                "target": {"node": "slice", "port": "image"},
            },
            {
                "id": "e2",
                "source": {"node": "slice", "port": "tiles"},
                "target": {"node": "det", "port": "tiles"},
            },
        ],
    }
    return {**base, **changes}


def setup(session: Session, clock: FakeClock) -> tuple[str, str]:
    """Create a project with one class.

    Args:
        session: Write session.
        clock: Fake clock.

    Returns:
        The project id and the class id.
    """
    project = ProjectService(clock).create(session, "P")
    classes = ClassCatalog(clock).update_classes(session, project.id, [ClassSpec(name="car")])
    return project.id, classes[0].id


def codes(issues: list[Any]) -> list[str]:
    """List the code values of issues.

    Args:
        issues: Engine issues.

    Returns:
        The codes.
    """
    return [issue.code.value for issue in issues]


def test_valid_document_has_no_issues(session: Session, clock: FakeClock) -> None:
    """A document that fits the registry and the project's classes is valid."""
    pid, cid = setup(session, clock)
    assert WorkflowValidationService().validate(session, pid, document(cid), make_registry()) == []


def test_unknown_class_names_the_node(session: Session, clock: FakeClock) -> None:
    """A class the project lacks, and an archived one, are reported on the node."""
    pid, cid = setup(session, clock)
    service = WorkflowValidationService()
    (issue,) = service.validate(session, pid, document("ghost"), make_registry())
    assert (issue.code.value, issue.node_id) == ("workflow_unknown_class", "det")
    ClassCatalog(clock).update_classes(session, pid, [ClassSpec(name="bus")])
    assert codes(service.validate(session, pid, document(cid), make_registry())) == ["workflow_unknown_class"]


def test_graph_errors_are_found(session: Session, clock: FakeClock) -> None:
    """Missing input, unknown block, unknown version and a cycle each get their engine code."""
    pid, cid = setup(session, clock)
    service = WorkflowValidationService()
    base = document(cid)
    missing = service.validate(session, pid, document(cid, edges=base["edges"][:1]), make_registry())
    assert [(i.code.value, i.node_id, i.port) for i in missing] == [
        ("workflow_required_input_missing", "det", "tiles")
    ]
    for block, code in (("nope@1", "workflow_unknown_block"), ("slice@9", "workflow_unknown_block")):
        nodes = [{**base["nodes"][0]}, {"id": "slice", "block": block}, base["nodes"][2]]
        assert code in codes(service.validate(session, pid, document(cid, nodes=nodes), make_registry()))
    ends = (("a", "b", "ab"), ("b", "a", "ba"))
    loop = [
        {
            "id": eid,
            "source": {"node": src, "port": "detections"},
            "target": {"node": dst, "port": "detections"},
        }
        for src, dst, eid in ends
    ]
    cyclic = [
        {"id": "a", "block": "stitch@1"},
        {"id": "b", "block": "class_filter@1", "params": {"classes": []}},
    ]
    result = service.validate(session, pid, document(cid, nodes=cyclic, edges=loop), make_registry())
    assert "workflow_cycle" in codes(result)
    wrong = [
        {"id": "e1", "source": {"node": "in", "port": "image"}, "target": {"node": "det", "port": "tiles"}}
    ]
    assert "workflow_kind_mismatch" in codes(
        service.validate(session, pid, document(cid, edges=wrong), make_registry())
    )


def test_unparseable_documents_are_one_issue(session: Session, clock: FakeClock) -> None:
    """A document the engine cannot parse becomes an invalid-document issue without a node."""
    pid, _ = setup(session, clock)
    service = WorkflowValidationService()
    for bad in ({"schema_version": 1, "nodes": 3}, {"schema_version": float("nan")}, {"a": {1, 2}}):
        (issue,) = service.validate(session, pid, bad, make_registry())
        assert issue.code.value == "workflow_invalid_document" and issue.node_id is None


def test_unknown_project_is_refused(session: Session) -> None:
    """The project must exist."""
    with pytest.raises(ProjectError) as caught:
        WorkflowValidationService().validate(session, "nope", {}, make_registry())
    assert caught.value.code == "project_not_found"
