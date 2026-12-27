"""Tests for vision_workflow_builder.orchestration.fingerprints: database facts and sealing at release."""

from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session
from tests.vision_workflow_builder.conftest import FakeClock
from tests.vision_workflow_builder.storage.test_pipeline_tables import version as canvas_version
from tests.vision_workflow_builder.storage.test_project_tables import add_project
from tests.vision_workflow_builder.storage.test_run_tables import block_run, insert, pipeline_run
from tests.vision_workflow_builder.storage.test_workflow_tables import version as graph_version

from vision_workflow_builder.orchestration.fingerprints import (
    block_extra,
    canvas_document,
    graph_part,
    model_part,
    node_parts,
    seal_fingerprint,
    version_row,
)
from vision_workflow_builder.pipeline.document import PipelineNode
from vision_workflow_builder.pipeline.staleness import fingerprint, params_hash
from vision_workflow_builder.storage.model_tables import ModelRecord
from vision_workflow_builder.storage.pipeline_tables import PipelineVersion
from vision_workflow_builder.storage.run_tables import BlockRun, BlockRunInput

PROJECT = "p-P"
SHA = "a" * 64
IMPORT_NODE = {"id": "imp", "block": "import_data@1", "params": {"source_path": "/data/street"}}
PREDICT_NODE = {"id": "pre", "block": "predict@1", "params": {"model_id": "m1"}}
LINK = {"id": "e1", "source": {"node": "imp", "port": "items"}, "target": {"node": "pre", "port": "items"}}


def canvas(*nodes: dict[str, Any], edges: tuple[dict[str, Any], ...] = ()) -> dict[str, Any]:
    """Build a canvas document.

    Args:
        *nodes: Its nodes.
        edges: Its links.

    Returns:
        The document.
    """
    return {"schema_version": 1, "nodes": list(nodes), "edges": list(edges)}


def add_canvas(session: Session, clock: FakeClock, number: int, document: dict[str, Any]) -> None:
    """Insert a canvas version of project ``p-P``.

    Args:
        session: Session.
        clock: Fake clock.
        number: Version number.
        document: Its document.
    """
    row = canvas_version(PROJECT, number, clock)
    row.document = document
    insert(session, row)


def add_model(session: Session, model_id: str = "m1", sha: str = SHA) -> None:
    """Insert a workspace model.

    Args:
        session: Session.
        model_id: Model id.
        sha: SHA-256 of its file (its ``version``).
    """
    session.add(
        ModelRecord(
            id=model_id,
            name=model_id,
            version=sha,
            task="detection",
            format="onnx",
            input_width=64,
            input_height=64,
            class_names=["car"],
            size_bytes=1,
        )
    )
    session.flush()


def node(data: dict[str, Any]) -> PipelineNode:
    """Read a node.

    Args:
        data: The node as JSON.

    Returns:
        The node.
    """
    return PipelineNode.model_validate(data)


def test_versions_are_found_by_number_or_latest(session: Session, clock: FakeClock) -> None:
    """The latest or a numbered version is found; a missing or unreadable canvas gives nothing."""
    add_project(session, clock)
    assert canvas_document(session, PROJECT, None) is None
    add_canvas(session, clock, 1, canvas(IMPORT_NODE))
    add_canvas(session, clock, 2, canvas(IMPORT_NODE, PREDICT_NODE))
    latest = canvas_document(session, PROJECT, None)
    assert latest is not None and latest[0] == 2 and len(latest[1].nodes) == 2
    first = version_row(session, PipelineVersion, PROJECT, 1)
    assert first is not None and first.number == 1
    assert canvas_document(session, PROJECT, 3) is None
    add_canvas(session, clock, 3, {"schema_version": 1, "nodes": "x"})
    assert canvas_document(session, PROJECT, 3) is None


def test_predict_facts_resolve_model_and_graph(session: Session, clock: FakeClock) -> None:
    """Model id and SHA, item graph number and hash (latest when null), implicit by default; gone is null."""
    project = add_project(session, clock)
    add_model(session)
    insert(session, graph_version(PROJECT, 1, clock), graph_version(PROJECT, 2, clock))
    assert model_part(session, "m1") == ("m1", SHA)
    assert model_part(session, "gone") is None and model_part(session, None) is None
    assert graph_part(session, PROJECT, None) == "implicit"
    assert graph_part(session, PROJECT, {"mode": "implicit"}) == "implicit"
    assert graph_part(session, PROJECT, {"mode": "version", "number": 1}) == (1, "a" * 64)
    assert graph_part(session, PROJECT, {"mode": "version", "number": None}) == (2, "a" * 64)
    assert graph_part(session, PROJECT, {"mode": "version", "number": 9}) is None
    project.store_revision = 6
    assert block_extra(session, project, node(PREDICT_NODE)) == {
        "model": ["m1", SHA],
        "graph": "implicit",
        "store_revision": 6,
    }
    assert block_extra(session, project, node(IMPORT_NODE)) == {
        "source": "/data/street",
        "target": None,
        "sampling": None,
    }
    assert block_extra(session, project, node({"id": "x", "block": "later@1"})) == {}


def test_release_seals_inputs_and_the_run_fingerprint(session: Session, clock: FakeClock) -> None:
    """Input rows take the upstream fingerprints; the run its node's fingerprint with today's facts."""
    project = add_project(session, clock)
    add_model(session)
    add_canvas(session, clock, 1, canvas(IMPORT_NODE, PREDICT_NODE, edges=(LINK,)))
    insert(
        session,
        pipeline_run(PROJECT, clock),
        block_run(PROJECT, clock, id="b1", block_id="imp", state="done", fingerprint="f" * 64),
        block_run(
            PROJECT,
            clock,
            id="b2",
            block_id="pre",
            block_type="predict",
            state="queued",
            pipeline_run_id="r1",
        ),
        BlockRunInput(block_run_id="b2", port="items", upstream_block_run_id="b1"),
        BlockRunInput(block_run_id="b2", port="items", upstream_block_run_id=None),
    )
    project.store_revision = 3
    released = session.get_one(BlockRun, "b2")
    assert seal_fingerprint(session, released) is True
    sealed = session.scalars(select(BlockRunInput.upstream_fingerprint).order_by(BlockRunInput.id)).all()
    assert sealed == ["f" * 64, None]
    expected = node_parts(session, project, node(PREDICT_NODE), {"items": ["b1"]})
    assert released.fingerprint_parts == expected and expected["extra"]["store_revision"] == 3
    assert released.fingerprint == fingerprint(expected)
    assert released.params_hash == params_hash(PREDICT_NODE["params"])


def test_runs_without_a_node_keep_their_fingerprint(session: Session, clock: FakeClock) -> None:
    """A run outside a pipeline run, or whose node or canvas version is gone, is left as written."""
    add_project(session, clock)
    add_canvas(session, clock, 1, canvas(IMPORT_NODE))
    insert(
        session,
        pipeline_run(PROJECT, clock),
        pipeline_run(PROJECT, clock, id="r2", version_number=5),
        block_run(PROJECT, clock, id="b1", fingerprint="f" * 64),
        block_run(PROJECT, clock, id="b2", block_id="gone", pipeline_run_id="r1", fingerprint="f" * 64),
        block_run(PROJECT, clock, id="b3", pipeline_run_id="r2", fingerprint="f" * 64),
    )
    for run_id in ("b1", "b2", "b3"):
        row = session.get_one(BlockRun, run_id)
        assert seal_fingerprint(session, row) is False
        assert row.fingerprint == "f" * 64
