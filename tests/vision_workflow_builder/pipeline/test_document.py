"""Tests for vision_workflow_builder.pipeline.document."""

import json
from pathlib import Path
from typing import Any

import pytest

from vision_workflow_builder.pipeline.document import (
    PIPELINE_SCHEMA_VERSION,
    document_hash,
    document_to_json,
    parse_document,
)
from vision_workflow_builder.pipeline.issues import PipelineDocumentError, PipelineIssueCode
from vision_workflow_builder.workflow.hashing import hash_json

GOLDEN = Path(__file__).parents[2] / "fixtures" / "pipeline_document.json"
"""Golden canvas document shared with the frontend tests."""


def golden() -> dict[str, Any]:
    """Load the golden document.

    Returns:
        A fresh copy of the decoded fixture.
    """
    data: dict[str, Any] = json.loads(GOLDEN.read_text(encoding="utf-8"))
    return data


def test_golden_document_round_trips_unchanged() -> None:
    """Reading then writing the golden document gives back the same JSON, every field kept."""
    document = parse_document(golden())
    assert document_to_json(document) == golden()
    assert document.schema_version == PIPELINE_SCHEMA_VERSION


def test_nodes_expose_type_version_and_lookup() -> None:
    """A node splits its pinned reference; the document finds nodes by id."""
    document = parse_document(golden())
    node = document.node("predict_1")
    assert node is not None and (node.block_type, node.block_version) == ("predict", 1)
    assert document.node("missing") is None


def test_defaults_fill_optional_fields() -> None:
    """Title, params, ui and binding default to null and empty objects."""
    document = parse_document(
        {
            "schema_version": 1,
            "nodes": [{"id": "a", "block": "import_data@1"}],
            "edges": [
                {
                    "id": "e",
                    "source": {"node": "a", "port": "items"},
                    "target": {"node": "b", "port": "items"},
                }
            ],
        }
    )
    assert document_to_json(document)["nodes"][0] == {
        "id": "a",
        "block": "import_data@1",
        "title": None,
        "params": {},
        "ui": {},
    }
    assert document.edges[0].binding is None


def test_hash_is_the_canonical_json_hash_and_counts_ui() -> None:
    """The content hash is ``hash_json`` of the document; moving a block changes it."""
    data = golden()
    assert document_hash(parse_document(data)) == hash_json(data)
    data["nodes"][0]["ui"]["position"]["x"] = 10
    assert document_hash(parse_document(data)) != hash_json(golden())


@pytest.mark.parametrize(
    ("change", "field"),
    [
        (lambda data: data.pop("schema_version"), "schema_version"),
        (lambda data: data.update(schema_version=0), "schema_version"),
        (lambda data: data.update(schema_version=True), "schema_version"),
        (lambda data: data.update(extra=1), "extra"),
        (lambda data: data["nodes"][0].update(block="Import@1"), "nodes.0.block"),
        (lambda data: data["nodes"][0].update(block="import_data@0"), "nodes.0.block"),
        (lambda data: data["nodes"][0].update(title=""), "nodes.0.title"),
        (lambda data: data["nodes"][0].update(class_set=["a"]), "nodes.0.class_set"),
        (lambda data: data["nodes"][1].update(id=""), "nodes.1.id"),
        (lambda data: data["edges"][0].update(binding="current"), "edges.0.binding"),
        (lambda data: data["edges"][0]["source"].pop("port"), "edges.0.source.port"),
    ],
)
def test_bad_shapes_are_refused_with_the_field(change: Any, field: str) -> None:
    """Each shape problem becomes an invalid-document issue that names the field."""
    data = golden()
    change(data)
    with pytest.raises(PipelineDocumentError) as caught:
        parse_document(data)
    issue = caught.value.issues[0]
    assert issue.code is PipelineIssueCode.INVALID_DOCUMENT and issue.field == field


def test_every_shape_problem_is_reported() -> None:
    """Several problems in one document give one issue each, not only the first."""
    with pytest.raises(PipelineDocumentError) as caught:
        parse_document({"schema_version": 1, "nodes": [{"id": ""}, {"block": "x@1"}]})
    assert {issue.field for issue in caught.value.issues} == {"nodes.0.id", "nodes.0.block", "nodes.1.id"}


def test_newer_schema_asks_for_an_update() -> None:
    """A document from newer code is refused with its own code, not as malformed."""
    data = golden()
    data["schema_version"] = PIPELINE_SCHEMA_VERSION + 1
    with pytest.raises(PipelineDocumentError) as caught:
        parse_document(data)
    assert [issue.code for issue in caught.value.issues] == [PipelineIssueCode.SCHEMA_TOO_NEW]
