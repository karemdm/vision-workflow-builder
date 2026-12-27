"""Write an accepted run plan, and check the cancel requests of pipeline runs and block runs.

Contract: docs/design/13-slice1-contracts.md §3, §4, §5.3 and §7.1. ``write_pipeline_run`` is a writer task:
in one write it stores the pipeline run with its plan, one block run per block that runs (in run order),
their ``block_run_inputs`` and their ``input/input.json``. The orchestrator then releases the pipeline run
(``Orchestrator.release``).

- A block run whose upstream blocks all keep their last done run is written ``queued`` and its
  fingerprint is sealed in the same write (``seal_fingerprint``, B8a); a block run that reads a block
  running in the same plan is written ``waiting_deps`` and is sealed when the orchestrator releases it.
- An input row links each incoming link to the new block run of its upstream block, or to the last done
  run of an upstream block that does not run.
- ``input/input.json`` holds the block id and reference, the node's ``params`` under ``params``, the
  resolved inputs (upstream run ids and the fingerprints known now) and the pinned versions: a Predict
  block's model (id and SHA-256) and item graph (``implicit``, or the number and content hash it resolves
  to now). The Predict service resolves and pins them again in its activity when it launches.
- Decision (B8b, working decision, open to review): a plan in which nothing runs is written as a pipeline
  run that is ``done`` at once, so Run pipeline on an up-to-date canvas still leaves a record.

Cancel refusals: ``pipeline_run_finished`` and ``block_run_finished`` (409) once the run ended.
"""

from pathlib import Path
from typing import Any

from sqlalchemy.orm import Session

from vision_workflow_builder.core.errors import AppError
from vision_workflow_builder.orchestration.fingerprints import graph_part, model_part, seal_fingerprint
from vision_workflow_builder.orchestration.orchestrator import upstream_links
from vision_workflow_builder.orchestration.planning import DONE_STATE_VALUES, RunPlan, edges_into
from vision_workflow_builder.orchestration.run_files import unused_short_id, write_run_input
from vision_workflow_builder.orchestration.state import load_block_run, newest_run, pipeline_run_detail
from vision_workflow_builder.pipeline.document import PipelineNode
from vision_workflow_builder.pipeline.run_states import (
    ACTIVE_BLOCK_RUN_STATES,
    BlockRunKind,
    BlockRunState,
    PipelineRunState,
)
from vision_workflow_builder.pipeline.staleness import IMPLICIT_GRAPH, PREDICT_BLOCK, params_hash
from vision_workflow_builder.storage.base import utc_now
from vision_workflow_builder.storage.run_tables import BlockRun, BlockRunInput, PipelineRun

PIPELINE_RUN_FINISHED = "pipeline_run_finished"
BLOCK_RUN_FINISHED = "block_run_finished"


def graph_pin(graph: tuple[int, str] | str | None) -> dict[str, Any] | None:
    """Describe a resolved item graph for ``input.json``.

    Args:
        graph: What ``graph_part`` resolved.

    Returns:
        ``{"mode": "implicit"}``, ``{"mode": "version", "number", "hash"}``, or ``None`` when the version
        is gone.
    """
    if isinstance(graph, tuple):
        return {"mode": "version", "number": graph[0], "hash": graph[1]}
    return None if graph is None else {"mode": IMPLICIT_GRAPH}


def pinned_versions(session: Session, project_id: str, node: PipelineNode) -> dict[str, Any]:
    """Resolve the versions a block run pins in its ``input.json``.

    Args:
        session: Open session.
        project_id: Project identifier.
        node: The canvas node.

    Returns:
        Predict: ``{"model": {"id", "sha256"} | None, "graph": {"mode": "implicit"} | {"mode": "version",
        "number", "hash"} | None}`` (``None`` when nothing is picked or the version is gone); else ``{}``.
    """
    if node.block_type != PREDICT_BLOCK:
        return {}
    model = model_part(session, node.params.get("model_id"))
    return {
        "model": None if model is None else {"id": model[0], "sha256": model[1]},
        "graph": graph_pin(graph_part(session, project_id, node.params.get("graph"))),
    }


def input_document(session: Session, node: PipelineNode, block_run: BlockRun) -> dict[str, Any]:
    """Build the resolved-input snapshot of a new block run (13 §3).

    Args:
        session: Write session; the run's input rows are flushed.
        node: Its canvas node.
        block_run: The block run.

    Returns:
        ``{block_id, block, params, inputs: {port: [{block_run_id, block_id, fingerprint}]}, pinned}``.
    """
    inputs: dict[str, list[dict[str, Any]]] = {}
    for link, upstream in upstream_links(session, block_run.id):
        inputs.setdefault(link.port, []).append(
            {
                "block_run_id": link.upstream_block_run_id,
                "block_id": None if upstream is None else upstream.block_id,
                "fingerprint": link.upstream_fingerprint,
            }
        )
    return {
        "block_id": node.id,
        "block": node.block,
        "params": dict(node.params),
        "inputs": inputs,
        "pinned": pinned_versions(session, block_run.project_id, node),
    }


def add_block_run(
    session: Session,
    workspace: Path,
    plan: RunPlan,
    pipeline_run_id: str,
    node: PipelineNode,
    run_ids: dict[str, str],
) -> BlockRun:
    """Write the block run of one block of the plan with its inputs and its ``input.json``.

    Args:
        session: Write session.
        workspace: Workspace folder.
        plan: The plan.
        pipeline_run_id: The new pipeline run.
        node: The block that runs.
        run_ids: New block run id of each block already written; this block is added.

    Returns:
        The row, ``queued`` and sealed, or ``waiting_deps``.
    """
    links: list[tuple[str, str]] = []
    waiting = False
    for edge in edges_into(plan.document, node.id):
        upstream_id = run_ids.get(edge.source.node)
        if upstream_id is not None:
            waiting = True
        else:
            done = newest_run(session, plan.project_id, edge.source.node, DONE_STATE_VALUES)
            upstream_id = None if done is None else done.id
        if upstream_id is not None and (edge.target.port, upstream_id) not in links:
            links.append((edge.target.port, upstream_id))
    row = BlockRun(
        id=unused_short_id(session, BlockRun),
        project_id=plan.project_id,
        pipeline_run_id=pipeline_run_id,
        kind=BlockRunKind.BLOCK.value,
        block_id=node.id,
        block_type=node.block_type,
        block_version=node.block_version,
        state=(BlockRunState.WAITING_DEPS if waiting else BlockRunState.QUEUED).value,
        params_hash=params_hash(node.params),
        fingerprint_parts={},
        outputs={},
    )
    session.add(row)
    session.flush()
    session.add_all(
        BlockRunInput(block_run_id=row.id, port=port, upstream_block_run_id=up) for port, up in links
    )
    session.flush()
    if not waiting:
        seal_fingerprint(session, row)
    write_run_input(session, workspace, row, input_document(session, node, row))
    run_ids[node.id] = row.id
    return row


def write_pipeline_run(session: Session, *, workspace: Path, plan: RunPlan) -> str:
    """Store an accepted plan as a pipeline run with its block runs (writer task).

    Args:
        session: Write session; the plan must have been built (and refused) on it.
        workspace: Workspace folder (run folders).
        plan: The plan.

    Returns:
        The pipeline run id.
    """
    request = plan.request
    run = PipelineRun(
        id=unused_short_id(session, PipelineRun),
        project_id=plan.project_id,
        version_number=request.version_number,
        scope=request.scope.value,
        root_block_id=request.root_block_id,
        plan=[entry.to_json() for entry in plan.entries],
        state=PipelineRunState.RUNNING.value,
    )
    session.add(run)
    session.flush()
    run_ids: dict[str, str] = {}
    for block_id in plan.running:
        node = plan.document.node(block_id)
        if node is not None:
            add_block_run(session, workspace, plan, run.id, node, run_ids)
    if not run_ids:
        run.state = PipelineRunState.DONE.value
        run.finished_at = utc_now()
    session.flush()
    return run.id


def cancellable_pipeline_run(session: Session, project_id: str, pipeline_run_id: str) -> PipelineRun:
    """Load a pipeline run that Stop may still cancel.

    Args:
        session: Open session.
        project_id: Project identifier.
        pipeline_run_id: The pipeline run.

    Returns:
        The running pipeline run.

    Raises:
        AppError: ``project_not_found``, ``pipeline_run_not_found`` or ``pipeline_run_finished`` (``state``).
    """
    run = pipeline_run_detail(session, project_id, pipeline_run_id).run
    if run.state != PipelineRunState.RUNNING.value:
        raise AppError(
            PIPELINE_RUN_FINISHED,
            {"run_id": run.id, "state": run.state},
            f"pipeline run {run.id} already ended {run.state}",
        )
    return run


def cancellable_block_run(session: Session, project_id: str, block_run_id: str) -> BlockRun:
    """Load a block run that may still be cancelled.

    Args:
        session: Open session.
        project_id: Project identifier.
        block_run_id: The block run.

    Returns:
        The unfinished block run.

    Raises:
        AppError: ``project_not_found``, ``block_run_not_found`` or ``block_run_finished`` (``state``).
    """
    row = load_block_run(session, project_id, block_run_id)
    if BlockRunState(row.state) not in ACTIVE_BLOCK_RUN_STATES:
        raise AppError(
            BLOCK_RUN_FINISHED,
            {"block_run_id": row.id, "state": row.state},
            f"block run {row.id} already ended {row.state}",
        )
    return row
