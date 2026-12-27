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
from vision_workflow_builder.storage.model_tables import ModelRecord
from vision_workflow_builder.workflow.blocks import builtin_registry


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


def detect_document(class_ids: list[str], model_id: str) -> dict[str, Any]:
    """Build a document with an input feeding a real Detect block.

    Args:
        class_ids: The Detect block's class set.
        model_id: The model it names.

    Returns:
        The document.
    """
    return {
        "schema_version": 1,
        "nodes": [
            {"id": "in", "block": "input@1"},
            {"id": "det", "block": "detect@1", "params": {"model_id": model_id}, "class_set": class_ids},
        ],
        "edges": [
            {
                "id": "e1",
                "source": {"node": "in", "port": "image"},
                "target": {"node": "det", "port": "image"},
            }
        ],
    }


def test_detect_models_are_checked_against_the_registry(session: Session, clock: FakeClock) -> None:
    """An unknown model and a class set longer than the model's classes are issues with param and rule."""
    pid, cid = setup(session, clock)
    classes = ClassCatalog(clock).update_classes(
        session, pid, [ClassSpec(id=cid, name="car"), ClassSpec(name="bus")]
    )
    session.add(
        ModelRecord(
            id="m1",
            name="one",
            version="v" * 64,
            task="detection",
            format="onnx",
            input_width=64,
            input_height=64,
            class_names=["car"],
            size_bytes=1,
        )
    )
    session.flush()
    service, registry = WorkflowValidationService(), builtin_registry()
    assert service.validate(session, pid, detect_document([cid], "m1"), registry) == []
    long_set = detect_document([classes[0].id, classes[1].id], "m1")
    (too_long,) = service.validate(session, pid, long_set, registry)
    assert (too_long.code.value, too_long.node_id, too_long.param, too_long.rule) == (
        "workflow_class_set_too_long",
        "det",
        "class_set",
        "class_set_too_long",
    )
    (missing,) = service.validate(session, pid, detect_document([cid], "gone"), registry)
    assert (missing.code.value, missing.param, missing.rule) == (
        "workflow_model_not_found",
        "model_id",
        "model_not_found",
    )


def test_zero_shot_prompts_are_checked_against_the_model_vocabulary(
    session: Session, clock: FakeClock
) -> None:
    """The service hands the model's class names over, so an unknown prompt is reported on save."""
    pid, cid = setup(session, clock)
    session.add(
        ModelRecord(
            id="z1",
            name="owl",
            version="z" * 64,
            task="zero_shot_detection",
            format="onnx",
            input_width=64,
            input_height=64,
            head="text_queries",
            class_names=["cat", "dog"],
            size_bytes=1,
        )
    )
    session.flush()
    document = detect_document([cid], "z1")
    document["nodes"][1] |= {"block": "zero_shot_detect@1", "params": {"model_id": "z1", "prompts": ["dog"]}}
    service, registry = WorkflowValidationService(), builtin_registry()
    assert service.validate(session, pid, document, registry) == []
    document["nodes"][1]["params"]["prompts"] = ["horse"]
    (unknown,) = service.validate(session, pid, document, registry)
    assert (unknown.code.value, unknown.param, unknown.rule) == (
        "workflow_prompt_not_in_model",
        "prompts",
        "prompt_not_in_model",
    )
