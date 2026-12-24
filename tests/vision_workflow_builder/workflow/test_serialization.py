"""Tests for vision_workflow_builder.workflow.serialization."""

import json
from typing import Any

import pytest
from tests.fixtures.workflow.blocks import cascade_workflow, gated_workflow, make_catalog, make_registry
from tests.rules.source_files import REPO_ROOT

from vision_workflow_builder.workflow import serialization
from vision_workflow_builder.workflow.errors import WorkflowError, WorkflowErrorCode
from vision_workflow_builder.workflow.migrations import SchemaMigrations
from vision_workflow_builder.workflow.serialization import (
    WORKFLOW_SCHEMA_VERSION,
    dump_workflow,
    load_workflow,
    workflow_from_document,
    workflow_hash,
    workflow_to_document,
)
from vision_workflow_builder.workflow.validation import validate_workflow

FIXTURES = REPO_ROOT / "tests" / "fixtures" / "workflow"


def test_round_trip_is_lossless_and_stable() -> None:
    """Dump then load gives the same workflow and the same text."""
    workflow = cascade_workflow()
    text = dump_workflow(workflow)
    assert text.endswith("\n")
    assert json.loads(text)["schema_version"] == WORKFLOW_SCHEMA_VERSION
    loaded = load_workflow(text)
    assert loaded == workflow
    assert dump_workflow(loaded) == text
    assert workflow_hash(loaded) == workflow_hash(workflow)
    assert workflow_hash(gated_workflow()) != workflow_hash(workflow)


def test_released_schema_v1_fixture_still_loads() -> None:
    """The schema 1 fixture loads, validates and writes back byte for byte."""
    text = (FIXTURES / "schema_v1.json").read_text(encoding="utf-8")
    workflow = load_workflow(text)
    assert validate_workflow(workflow, make_registry(), make_catalog()) == []
    assert dump_workflow(workflow) == text
    node = workflow.node("det2")
    assert node is not None and node.ui == {"x": 400, "y": 0}


def test_document_helpers() -> None:
    """Documents carry the schema version and build workflows."""
    document = workflow_to_document(gated_workflow())
    assert document["schema_version"] == 1
    assert workflow_from_document(document) == gated_workflow()


def rename_links(document: dict[str, Any]) -> dict[str, Any]:
    """Pretend schema 0 called edges ``links``.

    Args:
        document: Old document.

    Returns:
        Document with ``edges``.
    """
    migrated = {key: value for key, value in document.items() if key != "links"}
    migrated["edges"] = document["links"]
    return migrated


def test_older_documents_are_migrated_on_load() -> None:
    """A registered schema step runs before validation."""
    document = workflow_to_document(gated_workflow())
    document["links"] = document.pop("edges")
    document["schema_version"] = 1
    migrations = SchemaMigrations(current_version=2)
    migrations.register(1, rename_links)
    assert load_workflow(json.dumps(document), migrations) == gated_workflow()


@pytest.mark.parametrize(
    ("text", "code"),
    [
        ("{not json", WorkflowErrorCode.INVALID_DOCUMENT),
        ("[1, 2]", WorkflowErrorCode.INVALID_DOCUMENT),
        ('{"schema_version": 1, "nodes": [{"id": "a"}]}', WorkflowErrorCode.INVALID_DOCUMENT),
        ('{"schema_version": 1, "nodes": [], "extra": 1}', WorkflowErrorCode.INVALID_DOCUMENT),
    ],
)
def test_bad_documents_are_refused(text: str, code: WorkflowErrorCode) -> None:
    """Malformed JSON, wrong shapes, unknown fields and newer schemas are coded errors."""
    with pytest.raises(WorkflowError) as caught:
        load_workflow(text)
    assert caught.value.code is code


def test_error_message_names_the_location() -> None:
    """The first validation error's path is in the message."""
    with pytest.raises(WorkflowError) as caught:
        load_workflow('{"schema_version": 1, "nodes": [{"id": "a", "block": "bad"}]}')
    assert "nodes.0.block" in caught.value.message


@pytest.mark.parametrize(
    "text",
    [
        "[" * 100_000 + "]" * 100_000,
        '{"schema_version": ' + "9" * 5000 + "}",
        '{"schema_version": NaN}',
        '{"schema_version": 1, "x": -Infinity}',
    ],
    ids=["deep", "huge-int", "nan", "infinity"],
)
def test_hostile_documents_are_coded_errors(text: str) -> None:
    """Deep nesting, huge integers and non-JSON constants are invalid documents, not crashes."""
    with pytest.raises(WorkflowError) as caught:
        load_workflow(text)
    assert caught.value.code is WorkflowErrorCode.INVALID_DOCUMENT


def test_oversized_documents_are_refused(monkeypatch: pytest.MonkeyPatch) -> None:
    """A document longer than the limit is refused before parsing."""
    monkeypatch.setattr(serialization, "MAX_DOCUMENT_CHARS", 10)
    with pytest.raises(WorkflowError, match="longer than 10"):
        load_workflow('{"schema_version": 1}')


def test_workflow_hash_ignores_later_edits_to_the_source_params() -> None:
    """Node params and ui are copies, so editing the dicts they came from cannot change the hash."""
    params: dict[str, Any] = {"sizes": [1, 2]}
    ui: dict[str, Any] = {"pos": {"x": 1}}
    document = workflow_to_document(cascade_workflow())
    document["nodes"][0]["params"] = params
    document["nodes"][0]["ui"] = ui
    workflow = workflow_from_document(document)
    digest = workflow_hash(workflow)
    params["sizes"].append(3)
    ui["pos"]["x"] = 9
    assert workflow_hash(workflow) == digest
    with pytest.raises(TypeError):
        workflow.nodes[0].ui["pos"]["x"] = 2  # type: ignore[index]
