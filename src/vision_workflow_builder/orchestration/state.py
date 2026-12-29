"""Read the state of a project's canvas, its pipeline runs and its block runs.

Contract: docs/design/13-slice1-contracts.md §7.1.

``pipeline_state`` answers ``GET …/pipeline/state``: for each node of the latest canvas version, the state it
shows (``pipeline.staleness.block_status``), why it is stale, the progress of its active run, its last
finished run and its key count, plus the pipeline run in progress.

Decision (B8a): **``running`` is derived at read time.** The orchestrator moves a run only on terminal
events, so a submitted run stays ``queued`` in its row; a ``queued`` or ``running`` run whose linked
activity is ``running`` is reported ``running`` here, with the activity's progress, in the state payload and
in every run row these reads return. ``eta_seconds`` stays null in slice 1: activities record no start time.
"""

from collections.abc import Iterable, Mapping
from dataclasses import dataclass, replace
from datetime import datetime
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from vision_workflow_builder.activities.models import ActivityStatus
from vision_workflow_builder.core.errors import AppError
from vision_workflow_builder.orchestration.actions import list_run_rows
from vision_workflow_builder.orchestration.fingerprints import canvas_document, node_parts
from vision_workflow_builder.pipeline.document import PipelineDocument, PipelineNode
from vision_workflow_builder.pipeline.run_states import (
    ACTIVE_BLOCK_RUN_STATES,
    BlockRunKind,
    BlockRunState,
    PipelineRunState,
)
from vision_workflow_builder.pipeline.staleness import IMPORT_BLOCK, PREDICT_BLOCK, RunFacts, block_status
from vision_workflow_builder.projects.service import load_project
from vision_workflow_builder.storage.pagination import DEFAULT_LIMIT, Page, paginate
from vision_workflow_builder.storage.project_tables import Item, Project, Task
from vision_workflow_builder.storage.run_tables import Artifact, BlockRun, BlockRunInput, PipelineRun
from vision_workflow_builder.storage.tables import ActivityRecord

PIPELINE_RUN_NOT_FOUND = "pipeline_run_not_found"
BLOCK_RUN_NOT_FOUND = "block_run_not_found"
ACTIVE_STATE_VALUES = tuple(state.value for state in ACTIVE_BLOCK_RUN_STATES)
FINISHED_STATE_VALUES = tuple(state.value for state in BlockRunState if state not in ACTIVE_BLOCK_RUN_STATES)
LIVE_STATES = frozenset({BlockRunState.QUEUED, BlockRunState.RUNNING})
"""Stored states a running activity turns into ``running``."""
PIPELINE_RUN_SORT = {"created_at": PipelineRun.created_at}


@dataclass(frozen=True)
class LiveRun:
    """A block run row with its state as the user sees it now.

    Attributes:
        row: The stored row.
        state: Its state, ``running`` when its activity runs.
        progress: Share done (0 to 1) of a running run, else ``None``.
    """

    row: BlockRun
    state: str
    progress: float | None = None


@dataclass(frozen=True)
class LastRunView:
    """The newest finished run of a block.

    Attributes:
        id: Block run id.
        state: ``done``, ``failed``, ``cancelled`` or ``output_removed``.
        finished_at: End time.
        error: ``{code, message, params}`` of a run that did not succeed, else ``None``.
    """

    id: str
    state: str
    finished_at: datetime | None
    error: dict[str, Any] | None


@dataclass(frozen=True)
class BlockStateView:
    """The state of one canvas block.

    Attributes:
        state: A block state (12 §1.6): derived, or the state of its active or last run.
        stale_reasons: Why it needs a run; empty unless ``state`` is ``stale``.
        progress: Share done while running, else ``None``.
        eta_seconds: Seconds left; always ``None`` in slice 1.
        last_run: Its newest finished run.
        active_run_id: Its newest unfinished run.
        key_count: Items imported (Import) or predicted (Predict) by its last done run.
    """

    state: str
    stale_reasons: list[str]
    progress: float | None
    eta_seconds: int | None
    last_run: LastRunView | None
    active_run_id: str | None
    key_count: int | None


@dataclass(frozen=True)
class ActivePipelineRunView:
    """The pipeline run in progress.

    Attributes:
        id: Pipeline run id.
        state: Always ``running``.
        scope: ``block``, ``from``, ``all`` or ``selected``.
        root_block_id: Block a ``block`` or ``from`` run started at.
        version_number: Canvas version it planned from.
        created_at: Start time.
    """

    id: str
    state: str
    scope: str
    root_block_id: str | None
    version_number: int
    created_at: datetime


@dataclass(frozen=True)
class PipelineStateView:
    """What ``GET …/pipeline/state`` answers.

    Attributes:
        version_number: Latest canvas version, ``None`` before the first save.
        store_revision: The project's ``store_revision``.
        blocks: State of each node of that version, by node id.
        active_pipeline_run: The newest running pipeline run, if any.
    """

    version_number: int | None
    store_revision: int
    blocks: dict[str, BlockStateView]
    active_pipeline_run: ActivePipelineRunView | None


@dataclass(frozen=True)
class NodeRuns:
    """The runs of one canvas node that decide its state.

    Attributes:
        active: Newest unfinished run, live.
        last_finished: Newest finished run.
        last_done: Newest run in ``done``.
    """

    active: LiveRun | None
    last_finished: BlockRun | None
    last_done: BlockRun | None


@dataclass(frozen=True)
class BlockRunDetail:
    """One block run with its files and resolved inputs.

    Attributes:
        run: The run, live.
        artifacts: Its artifact rows, by path.
        inputs: Its input rows, in order.
    """

    run: LiveRun
    artifacts: list[Artifact]
    inputs: list[BlockRunInput]


@dataclass(frozen=True)
class PipelineRunDetail:
    """One pipeline run with its block runs.

    Attributes:
        run: The pipeline run.
        block_runs: Its block runs, oldest first, live.
    """

    run: PipelineRun
    block_runs: list[LiveRun]


def live_run(row: BlockRun, activity: ActivityRecord | None) -> LiveRun:
    """Derive the state a block run shows from its linked activity.

    Args:
        row: The block run.
        activity: Its activity row, if any.

    Returns:
        ``running`` with the activity's progress when the run is ``queued`` or ``running`` and its
        activity runs; else the stored state without progress.
    """
    if (
        activity is not None
        and BlockRunState(row.state) in LIVE_STATES
        and activity.status == ActivityStatus.RUNNING.value
    ):
        return LiveRun(row, BlockRunState.RUNNING.value, activity.progress)
    return LiveRun(row, row.state)


def live_runs(session: Session, rows: Iterable[BlockRun]) -> list[LiveRun]:
    """Derive the shown state of several block runs with one query for their activities.

    Args:
        session: Open session.
        rows: Block runs.

    Returns:
        The live runs, in the same order.
    """
    rows = list(rows)
    ids = {
        row.activity_id for row in rows if row.activity_id is not None and row.state in ACTIVE_STATE_VALUES
    }
    activities = (
        {
            record.id: record
            for record in session.scalars(select(ActivityRecord).where(ActivityRecord.id.in_(ids)))
        }
        if ids
        else {}
    )
    return [live_run(row, activities.get(row.activity_id or "")) for row in rows]


def newest_run(session: Session, project_id: str, block_id: str, states: Iterable[str]) -> BlockRun | None:
    """Find the newest block run of a node in some states.

    Args:
        session: Open session.
        project_id: Project identifier.
        block_id: Node id.
        states: Run state values accepted.

    Returns:
        The run, or ``None``.
    """
    return session.scalars(
        select(BlockRun)
        .where(
            BlockRun.project_id == project_id,
            BlockRun.kind == BlockRunKind.BLOCK.value,
            BlockRun.block_id == block_id,
            BlockRun.state.in_(list(states)),
        )
        .order_by(BlockRun.created_at.desc(), BlockRun.id.desc())
        .limit(1)
    ).first()


def node_runs(session: Session, project_id: str, block_id: str) -> NodeRuns:
    """Load the runs that decide a node's state.

    Args:
        session: Open session.
        project_id: Project identifier.
        block_id: Node id.

    Returns:
        Its newest active, finished and done runs.
    """
    active = newest_run(session, project_id, block_id, ACTIVE_STATE_VALUES)
    return NodeRuns(
        active=None if active is None else live_runs(session, [active])[0],
        last_finished=newest_run(session, project_id, block_id, FINISHED_STATE_VALUES),
        last_done=newest_run(session, project_id, block_id, [BlockRunState.DONE.value]),
    )


def run_facts(row: BlockRun | None) -> RunFacts | None:
    """Turn a block run row into what staleness reads.

    Args:
        row: The row, if any.

    Returns:
        Its facts, or ``None``.
    """
    if row is None:
        return None
    return RunFacts(
        id=row.id,
        state=BlockRunState(row.state),
        adopted=row.adopted,
        fingerprint=row.fingerprint,
        fingerprint_parts=dict(row.fingerprint_parts or {}),
        finished_at=row.finished_at,
        error=row.error,
    )


def current_inputs(
    document: PipelineDocument, node_id: str, done: Mapping[str, BlockRun | None]
) -> dict[str, list[str]]:
    """List the upstream runs a node would read now: the last done run of each linked block.

    Args:
        document: The canvas document.
        node_id: Node id.
        done: Last done run of each node.

    Returns:
        Upstream run ids per input port; a linked block without a done run adds nothing.
    """
    inputs: dict[str, list[str]] = {}
    for edge in document.edges:
        upstream = done.get(edge.source.node) if edge.target.node == node_id else None
        if upstream is not None:
            inputs.setdefault(edge.target.port, []).append(upstream.id)
    return inputs


def key_count(session: Session, row: BlockRun | None) -> int | None:
    """Count what a block's last done run produced.

    Args:
        session: Open session.
        row: Its last done run, if any.

    Returns:
        Import: items of the tasks in ``outputs.task_ids`` that still exist, without the items an append
        is still writing (from ``item_count`` on, see ``tasks/import_rows.py``); Predict:
        the items predicted without error (``outputs.summary.done``, the worker's count); else ``None``.
    """
    if row is None:
        return None
    outputs = dict(row.outputs or {})
    if row.block_type == IMPORT_BLOCK:
        task_ids = [value for value in outputs.get("task_ids") or [] if isinstance(value, str)]
        if not task_ids:
            return 0
        return int(
            session.scalar(
                select(func.count())
                .select_from(Item)
                .join(Task, Task.id == Item.task_id)
                .where(Item.task_id.in_(task_ids), Item.position < Task.item_count)
            )
            or 0
        )
    summary = outputs.get("summary")
    items = summary.get("done") if isinstance(summary, Mapping) else None
    return items if row.block_type == PREDICT_BLOCK and isinstance(items, int) else None


def last_run_view(row: BlockRun | None) -> LastRunView | None:
    """Describe a block's newest finished run.

    Args:
        row: The run, if any.

    Returns:
        Its id, state, end time and error, or ``None``.
    """
    if row is None:
        return None
    return LastRunView(row.id, row.state, row.finished_at, None if row.error is None else dict(row.error))


def block_view(
    session: Session,
    project: Project,
    document: PipelineDocument,
    node: PipelineNode,
    runs: Mapping[str, NodeRuns],
) -> BlockStateView:
    """Compute the state of one canvas node.

    Args:
        session: Open session.
        project: The project row.
        document: The canvas document.
        node: The node.
        runs: The deciding runs of every node.

    Returns:
        Its state entry.
    """
    own = runs[node.id]
    done = {node_id: entry.last_done for node_id, entry in runs.items()}
    current = node_parts(session, project, node, current_inputs(document, node.id, done))
    active = None if own.active is None else BlockRunState(own.active.state)
    status = block_status(current, active, run_facts(own.last_finished), run_facts(own.last_done))
    return BlockStateView(
        state=status.state,
        stale_reasons=[reason.value for reason in status.stale_reasons],
        progress=None if own.active is None else own.active.progress,
        eta_seconds=None,
        last_run=last_run_view(own.last_finished),
        active_run_id=None if own.active is None else own.active.row.id,
        key_count=key_count(session, own.last_done),
    )


def active_pipeline_run(session: Session, project_id: str) -> ActivePipelineRunView | None:
    """Find the pipeline run in progress.

    Args:
        session: Open session.
        project_id: Project identifier.

    Returns:
        The newest running pipeline run, or ``None``.
    """
    row = session.scalars(
        select(PipelineRun)
        .where(PipelineRun.project_id == project_id, PipelineRun.state == PipelineRunState.RUNNING.value)
        .order_by(PipelineRun.created_at.desc(), PipelineRun.id.desc())
        .limit(1)
    ).first()
    if row is None:
        return None
    return ActivePipelineRunView(
        row.id, row.state, row.scope, row.root_block_id, row.version_number, row.created_at
    )


def pipeline_state(session: Session, project_id: str) -> PipelineStateView:
    """Compute the state of every block of a project's latest canvas.

    Args:
        session: Read session.
        project_id: Project identifier (archived projects are read too).

    Returns:
        The state payload; no blocks before the first canvas save.

    Raises:
        ProjectError: With ``project_not_found``.
    """
    project = load_project(session, project_id)
    found = canvas_document(session, project_id, None)
    blocks: dict[str, BlockStateView] = {}
    if found is not None:
        document = found[1]
        runs = {node.id: node_runs(session, project_id, node.id) for node in document.nodes}
        blocks = {node.id: block_view(session, project, document, node, runs) for node in document.nodes}
    return PipelineStateView(
        version_number=None if found is None else found[0],
        store_revision=project.store_revision,
        blocks=blocks,
        active_pipeline_run=active_pipeline_run(session, project_id),
    )


def list_block_runs(
    session: Session,
    project_id: str,
    *,
    block_id: str | None = None,
    kind: BlockRunKind | None = None,
    limit: int = DEFAULT_LIMIT,
    cursor: str | None = None,
) -> Page:
    """List a project's block runs and action rows, newest first, with their live state.

    Args:
        session: Read session.
        project_id: Project identifier.
        block_id: Only rows of this node.
        kind: Only block runs or only action rows.
        limit: Page size.
        cursor: Cursor from the previous page.

    Returns:
        A page of ``LiveRun``.

    Raises:
        ProjectError: With ``project_not_found``.
    """
    load_project(session, project_id)
    page = list_run_rows(session, project_id, block_id=block_id, kind=kind, limit=limit, cursor=cursor)
    return replace(page, items=live_runs(session, page.items))


def load_block_run(session: Session, project_id: str, block_run_id: str) -> BlockRun:
    """Load a block run or action row of a project.

    Args:
        session: Open session.
        project_id: Project identifier.
        block_run_id: The row id.

    Returns:
        The row.

    Raises:
        ProjectError: With ``project_not_found``.
        AppError: With ``block_run_not_found`` when the project holds no such row.
    """
    load_project(session, project_id)
    row = session.get(BlockRun, block_run_id)
    if row is None or row.project_id != project_id:
        raise AppError(
            BLOCK_RUN_NOT_FOUND, {"block_run_id": block_run_id}, f"block run {block_run_id} does not exist"
        )
    return row


def block_run_detail(session: Session, project_id: str, block_run_id: str) -> BlockRunDetail:
    """Read one block run with its artifacts and resolved inputs.

    Args:
        session: Read session.
        project_id: Project identifier.
        block_run_id: The row id.

    Returns:
        The run, live, with its artifact and input rows.
    """
    row = load_block_run(session, project_id, block_run_id)
    artifacts = session.scalars(
        select(Artifact).where(Artifact.block_run_id == row.id).order_by(Artifact.path)
    )
    inputs = session.scalars(
        select(BlockRunInput).where(BlockRunInput.block_run_id == row.id).order_by(BlockRunInput.id)
    )
    return BlockRunDetail(live_runs(session, [row])[0], list(artifacts), list(inputs))


def list_pipeline_runs(
    session: Session, project_id: str, *, limit: int = DEFAULT_LIMIT, cursor: str | None = None
) -> Page:
    """List a project's pipeline runs, newest first.

    Args:
        session: Read session.
        project_id: Project identifier.
        limit: Page size.
        cursor: Cursor from the previous page.

    Returns:
        A page of ``PipelineRun`` rows.

    Raises:
        ProjectError: With ``project_not_found``.
    """
    load_project(session, project_id)
    return paginate(
        session,
        select(PipelineRun).where(PipelineRun.project_id == project_id),
        id_column=PipelineRun.id,
        sortable=PIPELINE_RUN_SORT,
        sort="created_at",
        descending=True,
        limit=limit,
        cursor=cursor,
    )


def pipeline_run_detail(session: Session, project_id: str, pipeline_run_id: str) -> PipelineRunDetail:
    """Read one pipeline run with its block runs.

    Args:
        session: Read session.
        project_id: Project identifier.
        pipeline_run_id: The pipeline run.

    Returns:
        The run and its block runs, oldest first, live.

    Raises:
        ProjectError: With ``project_not_found``.
        AppError: With ``pipeline_run_not_found`` when the project holds no such run.
    """
    load_project(session, project_id)
    run = session.get(PipelineRun, pipeline_run_id)
    if run is None or run.project_id != project_id:
        raise AppError(
            PIPELINE_RUN_NOT_FOUND,
            {"run_id": pipeline_run_id},
            f"pipeline run {pipeline_run_id} does not exist",
        )
    rows = session.scalars(
        select(BlockRun).where(BlockRun.pipeline_run_id == run.id).order_by(BlockRun.created_at, BlockRun.id)
    )
    return PipelineRunDetail(run, live_runs(session, rows))
