"""Response schemas of the pipeline state, pipeline run and block run reads.

Contract: docs/design/13-slice1-contracts.md §7.1.
"""

from datetime import datetime
from typing import Any

from vision_workflow_builder.orchestration.state import LiveRun
from vision_workflow_builder.web.action_schemas import RunRowResponse
from vision_workflow_builder.web.schemas import StrictModel


class LastRunResponse(StrictModel):
    """The newest finished run of a block.

    Attributes:
        id: Block run id.
        state: ``done``, ``failed``, ``cancelled`` or ``output_removed``.
        finished_at: End time (UTC).
        error: ``{code, message, params}`` of a run that did not succeed, else null.
    """

    id: str
    state: str
    finished_at: datetime | None
    error: dict[str, Any] | None


class BlockStateResponse(StrictModel):
    """The state of one canvas block.

    Attributes:
        state: Block state (12 §1.6).
        stale_reasons: Why it needs a run; empty unless ``state`` is ``stale``.
        progress: Share done (0 to 1) while running, else null.
        eta_seconds: Seconds left; null in slice 1.
        last_run: Its newest finished run.
        active_run_id: Its newest unfinished run.
        key_count: Items imported or predicted by its last done run.
    """

    state: str
    stale_reasons: list[str]
    progress: float | None
    eta_seconds: int | None
    last_run: LastRunResponse | None
    active_run_id: str | None
    key_count: int | None


class ActivePipelineRunResponse(StrictModel):
    """The pipeline run in progress.

    Attributes:
        id: Pipeline run id.
        state: ``running``.
        scope: ``block``, ``from``, ``all`` or ``selected``.
        root_block_id: Block a ``block`` or ``from`` run started at.
        version_number: Canvas version it planned from.
        created_at: Start time (UTC).
    """

    id: str
    state: str
    scope: str
    root_block_id: str | None
    version_number: int
    created_at: datetime


class PipelineStateResponse(StrictModel):
    """What ``GET …/pipeline/state`` answers.

    Attributes:
        version_number: Latest canvas version, null before the first save.
        store_revision: The project's ``store_revision``.
        blocks: State of each node of that version, by node id.
        active_pipeline_run: The pipeline run in progress, if any.
    """

    version_number: int | None
    store_revision: int
    blocks: dict[str, BlockStateResponse]
    active_pipeline_run: ActivePipelineRunResponse | None


class PipelineRunResponse(StrictModel):
    """One pipeline run.

    Attributes:
        id: Short id.
        project_id: Owning project.
        version_number: Canvas version it planned from.
        scope: ``block``, ``from``, ``all`` or ``selected``.
        root_block_id: Block a ``block`` or ``from`` run started at.
        plan: Ordered block ids with ``will_run`` and reason codes.
        state: Pipeline run state.
        created_at: Start time (UTC).
        finished_at: End time (UTC).
    """

    id: str
    project_id: str
    version_number: int
    scope: str
    root_block_id: str | None
    plan: list[dict[str, Any]]
    state: str
    created_at: datetime
    finished_at: datetime | None


class PipelineRunDetailResponse(PipelineRunResponse):
    """One pipeline run with its block runs.

    Attributes:
        block_runs: Its block runs, oldest first.
    """

    block_runs: list[RunRowResponse]


class ArtifactResponse(StrictModel):
    """One file or folder of a block run.

    Attributes:
        id: Artifact id.
        role: ``input``, ``output`` or ``tmp``.
        location: ``run`` (under the run folder) or ``activity`` (inside an activity folder).
        path: Path relative to the workspace.
        bytes: Cached size.
        created_at: Record time (UTC).
    """

    id: str
    role: str
    location: str
    path: str
    bytes: int
    created_at: datetime


class RunInputResponse(StrictModel):
    """One resolved input of a block run.

    Attributes:
        port: Input port.
        upstream_block_run_id: The upstream run; null once its row is gone.
        upstream_fingerprint: Its fingerprint when the run was queued; null for an adopted upstream.
    """

    port: str
    upstream_block_run_id: str | None
    upstream_fingerprint: str | None


class BlockRunDetailResponse(RunRowResponse):
    """One block run with its files and resolved inputs.

    Attributes:
        artifacts: Its artifact rows, by path.
        inputs: Its input rows, in order.
    """

    artifacts: list[ArtifactResponse]
    inputs: list[RunInputResponse]


def run_row(live: LiveRun) -> RunRowResponse:
    """Describe a block run with the state it shows now.

    Args:
        live: The run and its live state.

    Returns:
        The run row, ``state`` replaced by the live one.
    """
    row = RunRowResponse.model_validate(live.row, from_attributes=True)
    return row.model_copy(update={"state": live.state})
