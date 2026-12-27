"""Tests for vision_workflow_builder.pipeline.validation."""

import json
from pathlib import Path
from typing import Any

import pytest

from vision_workflow_builder.pipeline.document import PipelineDocument, parse_document
from vision_workflow_builder.pipeline.issues import PipelineIssueCode
from vision_workflow_builder.pipeline.ports import BlockPorts, PipelinePort, PipelinePortKind
from vision_workflow_builder.pipeline.validation import analyze_pipeline, validate_pipeline

Code = PipelineIssueCode
Kind = PipelinePortKind
GOLDEN = Path(__file__).parents[2] / "fixtures" / "pipeline_document.json"
CATALOG = {
    "import_data@1": BlockPorts(outputs=(PipelinePort("items", Kind.ITEMS),)),
    "predict@1": BlockPorts(
        inputs=(PipelinePort("items", Kind.ITEMS), PipelinePort("model", Kind.MODEL, required=False)),
        outputs=(PipelinePort("predictions", Kind.PREDICTIONS),),
    ),
    "relay@1": BlockPorts(
        inputs=(PipelinePort("items", Kind.ITEMS),), outputs=(PipelinePort("items", Kind.ITEMS),)
    ),
    "train@1": BlockPorts(
        inputs=(PipelinePort("items", Kind.ITEMS),), outputs=(PipelinePort("model", Kind.MODEL),)
    ),
}
"""Ports of test blocks (the real block manifests arrive with the block contract)."""


def canvas(nodes: dict[str, str], links: list[tuple[str, str, str, str]]) -> PipelineDocument:
    """Build a document from node blocks and links.

    Args:
        nodes: Block reference of each node, by node id, in saved order.
        links: ``(source node, source port, target node, target port)``; edge ids are ``e1``, ``e2``...

    Returns:
        The document.
    """
    edges = [
        {"id": f"e{index}", "source": {"node": a, "port": ap}, "target": {"node": b, "port": bp}}
        for index, (a, ap, b, bp) in enumerate(links, start=1)
    ]
    data: dict[str, Any] = {
        "schema_version": 1,
        "nodes": [{"id": node_id, "block": block} for node_id, block in nodes.items()],
        "edges": edges,
    }
    return parse_document(data)


def codes(document: PipelineDocument) -> list[tuple[Code, str | None]]:
    """Validate and keep each issue's code and edge id.

    Args:
        document: The document.

    Returns:
        ``(code, edge_id)`` per issue, in order.
    """
    return [(issue.code, issue.edge_id) for issue in validate_pipeline(document, CATALOG)]


def test_golden_document_is_valid() -> None:
    """The golden canvas (Import linked to Predict) has no issue."""
    document = parse_document(json.loads(GOLDEN.read_text(encoding="utf-8")))
    analysis = analyze_pipeline(document, CATALOG)
    assert analysis.is_valid and [edge.id for edge in analysis.edges] == ["e1"]


def test_empty_canvas_is_valid() -> None:
    """A new project's empty canvas is valid."""
    assert validate_pipeline(canvas({}, []), CATALOG) == []


def test_items_input_joins_several_links() -> None:
    """Two Import blocks may both feed one Predict items input."""
    document = canvas(
        {"a": "import_data@1", "b": "import_data@1", "p": "predict@1"},
        [("a", "items", "p", "items"), ("b", "items", "p", "items")],
    )
    assert codes(document) == []


def test_second_link_into_a_one_link_input_is_refused() -> None:
    """A model input takes one link; the second gets port_single_link on that input."""
    document = canvas(
        {"a": "import_data@1", "t1": "train@1", "t2": "train@1", "p": "predict@1"},
        [
            ("a", "items", "t1", "items"),
            ("a", "items", "t2", "items"),
            ("t1", "model", "p", "model"),
            ("t2", "model", "p", "model"),
        ],
    )
    issues = validate_pipeline(document, CATALOG)
    assert [(issue.code, issue.edge_id, issue.node_id, issue.port) for issue in issues] == [
        (Code.PORT_SINGLE_LINK, "e4", "p", "model")
    ]


def test_same_output_twice_into_one_input_is_refused() -> None:
    """Even an items input does not take the same output twice."""
    document = canvas(
        {"a": "import_data@1", "p": "predict@1"}, [("a", "items", "p", "items"), ("a", "items", "p", "items")]
    )
    assert codes(document) == [(Code.DUPLICATE_LINK, "e2")]


@pytest.mark.parametrize(
    ("link", "code", "port"),
    [
        (("t", "model", "p", "items"), Code.PORT_KIND_MISMATCH, "items"),
        (("t", "weights", "p", "items"), Code.UNKNOWN_PORT, "weights"),
        (("t", "model", "p", "images"), Code.UNKNOWN_PORT, "images"),
    ],
)
def test_link_ends_need_declared_ports_of_the_same_kind(
    link: tuple[str, str, str, str], code: Code, port: str
) -> None:
    """A link names declared ports, output to input, and both carry the same kind."""
    document = canvas(
        {"a": "import_data@1", "t": "train@1", "p": "predict@1"}, [("a", "items", "t", "items"), link]
    )
    issues = validate_pipeline(document, CATALOG)
    assert [(issue.code, issue.edge_id, issue.port) for issue in issues] == [(code, "e2", port)]


def test_ids_and_blocks_are_checked() -> None:
    """Repeated ids, unknown blocks and links to missing nodes are reported; unknown blocks' links are not."""
    data = {
        "schema_version": 1,
        "nodes": [
            {"id": "a", "block": "import_data@1"},
            {"id": "a", "block": "predict@1"},
            {"id": "x", "block": "import_data@9"},
        ],
        "edges": [
            {
                "id": "e1",
                "source": {"node": "a", "port": "items"},
                "target": {"node": "ghost", "port": "items"},
            },
            {"id": "e1", "source": {"node": "a", "port": "items"}, "target": {"node": "x", "port": "items"}},
            {"id": "e2", "source": {"node": "x", "port": "items"}, "target": {"node": "a", "port": "items"}},
        ],
    }
    issues = validate_pipeline(parse_document(data), CATALOG)
    assert [(issue.code, issue.node_id, issue.edge_id) for issue in issues] == [
        (Code.DUPLICATE_NODE_ID, "a", None),
        (Code.UNKNOWN_BLOCK, "x", None),
        (Code.UNKNOWN_NODE, None, "e1"),
        (Code.DUPLICATE_EDGE_ID, None, "e1"),
    ]


def test_every_link_of_a_loop_is_reported() -> None:
    """Each link on a loop gets pipeline_cycle; the link leading into the loop does not."""
    document = canvas(
        {"a": "import_data@1", "r1": "relay@1", "r2": "relay@1", "r3": "relay@1"},
        [
            ("a", "items", "r1", "items"),
            ("r1", "items", "r2", "items"),
            ("r2", "items", "r3", "items"),
            ("r3", "items", "r1", "items"),
        ],
    )
    assert codes(document) == [(Code.CYCLE, "e2"), (Code.CYCLE, "e3"), (Code.CYCLE, "e4")]


def test_a_block_linked_to_itself_is_a_loop() -> None:
    """A link from a block back into itself is a loop."""
    document = canvas({"r": "relay@1"}, [("r", "items", "r", "items")])
    issues = validate_pipeline(document, CATALOG)
    assert [(issue.code, issue.node_id) for issue in issues] == [(Code.CYCLE, "r")]
