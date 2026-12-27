"""Resolve the database facts of fingerprint v1, and seal a block run's fingerprint when it is released.

``pipeline/staleness.py`` is pure; this module reads what it needs (docs/design/13-slice1-contracts.md
§5.3): the model id and SHA-256 a Predict node picks (a model's ``version`` is the SHA-256 of its file),
the item graph version it runs (number and content hash, the latest when ``number`` is null) and the
project's ``store_revision``.

Decision (B8a): a block run's ``fingerprint``, ``fingerprint_parts`` and the ``upstream_fingerprint`` of
its ``block_run_inputs`` are sealed **when the run becomes ``queued``** (written ``queued`` by the run
endpoint, or released from ``waiting_deps`` by the orchestrator), in that same write. Only then are the
upstream runs done with their own fingerprints, and only then is a Predict run's ``store_revision`` the one
its upstream Import left; sealing earlier would leave Predict stale right after Run pipeline.
"""

from collections.abc import Mapping
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from vision_workflow_builder.pipeline.document import PipelineDocument, PipelineNode, parse_document
from vision_workflow_builder.pipeline.issues import PipelineDocumentError
from vision_workflow_builder.pipeline.staleness import (
    IMPLICIT_GRAPH,
    IMPORT_BLOCK,
    PREDICT_BLOCK,
    fingerprint,
    fingerprint_parts,
    import_extra,
    params_hash,
    predict_extra,
)
from vision_workflow_builder.storage.model_tables import ModelRecord
from vision_workflow_builder.storage.pipeline_tables import PipelineVersion
from vision_workflow_builder.storage.project_tables import Project
from vision_workflow_builder.storage.run_tables import BlockRun, BlockRunInput, PipelineRun
from vision_workflow_builder.storage.versioned_tables import VersionedDocumentMixin
from vision_workflow_builder.storage.workflow_tables import WorkflowVersion


def version_row[T: VersionedDocumentMixin](
    session: Session, table: type[T], project_id: str, number: int | None
) -> T | None:
    """Find one version of a project's versioned document.

    Args:
        session: Open session.
        table: ``PipelineVersion`` or ``WorkflowVersion``.
        project_id: Project identifier.
        number: Version number, or ``None`` for the latest.

    Returns:
        The row, or ``None`` when there is no such version.
    """
    if number is None:
        latest = select(func.max(table.number)).where(table.project_id == project_id).scalar_subquery()
        return session.scalars(
            select(table).where(table.project_id == project_id, table.number == latest)
        ).first()
    return session.scalars(
        select(table).where(table.project_id == project_id, table.number == number)
    ).first()


def canvas_document(
    session: Session, project_id: str, number: int | None
) -> tuple[int, PipelineDocument] | None:
    """Read a saved canvas version.

    Args:
        session: Open session.
        project_id: Project identifier.
        number: Canvas version number, or ``None`` for the latest.

    Returns:
        Its number and document, or ``None`` when there is no such version or it no longer reads.
    """
    row = version_row(session, PipelineVersion, project_id, number)
    if row is None:
        return None
    try:
        return row.number, parse_document(row.document)
    except PipelineDocumentError:
        return None


def model_part(session: Session, model_id: object) -> tuple[str, str] | None:
    """Resolve the model a Predict node picks.

    Args:
        session: Open session.
        model_id: The ``model_id`` parameter.

    Returns:
        Model id and SHA-256, or ``None`` when none is picked or the model is gone.
    """
    if not isinstance(model_id, str):
        return None
    row = session.get(ModelRecord, model_id)
    return None if row is None else (row.id, row.version)


def graph_part(session: Session, project_id: str, graph: object) -> tuple[int, str] | str | None:
    """Resolve the item graph a Predict node runs.

    Args:
        session: Open session.
        project_id: Project identifier.
        graph: The ``graph`` parameter: ``{"mode": "implicit"}`` (the default) or
            ``{"mode": "version", "number": int | None}``.

    Returns:
        ``"implicit"``, the version number and content hash, or ``None`` when the version is gone.
    """
    if not isinstance(graph, Mapping) or graph.get("mode", IMPLICIT_GRAPH) == IMPLICIT_GRAPH:
        return IMPLICIT_GRAPH
    number = graph.get("number")
    row = version_row(session, WorkflowVersion, project_id, number if isinstance(number, int) else None)
    return None if row is None else (row.number, row.content_hash)


def block_extra(session: Session, project: Project, node: PipelineNode) -> dict[str, Any]:
    """Build the ``extra`` part of a node from the database.

    Args:
        session: Open session.
        project: The project row (its ``store_revision``).
        node: The canvas node.

    Returns:
        The block's ``extra``; empty for a block type staleness v1 does not know.
    """
    if node.block_type == IMPORT_BLOCK:
        return import_extra(node.params)
    if node.block_type == PREDICT_BLOCK:
        return predict_extra(
            model_part(session, node.params.get("model_id")),
            graph_part(session, project.id, node.params.get("graph")),
            project.store_revision,
        )
    return {}


def node_parts(
    session: Session, project: Project, node: PipelineNode, inputs: Mapping[str, list[str]]
) -> dict[str, Any]:
    """Compute the fingerprint parts of a node with given upstream runs.

    Args:
        session: Open session.
        project: The project row.
        node: The canvas node.
        inputs: Upstream block run ids per input port.

    Returns:
        The parts (``pipeline.staleness.fingerprint_parts``).
    """
    return fingerprint_parts(
        node.block_type, node.block_version, node.params, inputs, block_extra(session, project, node)
    )


def run_node(session: Session, block_run: BlockRun) -> PipelineNode | None:
    """Find the canvas node a block run was planned from.

    Args:
        session: Open session.
        block_run: The block run.

    Returns:
        The node in the canvas version of its pipeline run, or ``None`` (no pipeline run, version or node).
    """
    if block_run.pipeline_run_id is None or block_run.block_id is None:
        return None
    pipeline_run = session.get(PipelineRun, block_run.pipeline_run_id)
    if pipeline_run is None:
        return None
    found = canvas_document(session, block_run.project_id, pipeline_run.version_number)
    return None if found is None else found[1].node(block_run.block_id)


def seal_fingerprint(session: Session, block_run: BlockRun) -> bool:
    """Seal the fingerprint of a block run that becomes ``queued`` (writer task, same write as the move).

    Each input row takes its upstream run's fingerprint; the run takes the fingerprint of its node with
    those upstream runs and the facts of now.

    Args:
        session: Write session.
        block_run: The run being queued.

    Returns:
        ``False`` when its node cannot be found; the input rows are still filled and the run keeps
        the fingerprint it was written with.
    """
    inputs: dict[str, list[str]] = {}
    links = session.scalars(select(BlockRunInput).where(BlockRunInput.block_run_id == block_run.id))
    for link in links:
        upstream = (
            None if link.upstream_block_run_id is None else session.get(BlockRun, link.upstream_block_run_id)
        )
        if upstream is not None:
            link.upstream_fingerprint = upstream.fingerprint
            inputs.setdefault(link.port, []).append(upstream.id)
    node = run_node(session, block_run)
    project = session.get(Project, block_run.project_id)
    if node is None or project is None:
        return False
    parts = node_parts(session, project, node, inputs)
    block_run.params_hash = params_hash(node.params)
    block_run.fingerprint_parts = parts
    block_run.fingerprint = fingerprint(parts)
    return True
