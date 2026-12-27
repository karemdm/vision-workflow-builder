"""Request and response schemas of the action endpoint, and of the run rows it shares with run history."""

from datetime import datetime
from typing import Any

from pydantic import Field

from vision_workflow_builder.web.schemas import StrictModel


class ActionRequest(StrictModel):
    """The use of an action.

    Attributes:
        block_id: Canvas node whose screen the action was used in, if any.
        params: Parameters of the action; each action checks its own.
    """

    block_id: str | None = Field(default=None, max_length=1000)
    params: dict[str, Any] = Field(default_factory=dict)


class RunRowResponse(StrictModel):
    """One row of ``block_runs``: a block run or an action row.

    Attributes:
        id: Short id.
        project_id: Owning project.
        pipeline_run_id: Pipeline run it belongs to; null for actions and adopted runs.
        kind: ``block`` or ``action``.
        block_id: Canvas node id, if any.
        block_type: Block type (for an action, the block type that owns it).
        block_version: Contract version of the block type.
        action: Action name when ``kind`` is ``action``.
        state: Run state.
        adopted: Whether lazy conversion created the run.
        activity_id: Activity the run was submitted as, if any.
        params_hash: Hash of the parameters.
        fingerprint: Fingerprint v1, if any.
        fingerprint_parts: Components of the fingerprint.
        outputs: Outputs of the run; for an action, ``{"params": ...}``.
        error: ``{code, message, params}`` of a failed run.
        bytes_input: Cached size of the input files.
        bytes_output: Cached size of the output files.
        bytes_tmp: Cached size of the temporary files.
        created_at: Creation time (UTC).
        started_at: Start time (UTC).
        finished_at: End time (UTC).
    """

    id: str
    project_id: str
    pipeline_run_id: str | None
    kind: str
    block_id: str | None
    block_type: str
    block_version: int
    action: str | None
    state: str
    adopted: bool
    activity_id: str | None
    params_hash: str
    fingerprint: str | None
    fingerprint_parts: dict[str, Any]
    outputs: dict[str, Any]
    error: dict[str, Any] | None
    bytes_input: int
    bytes_output: int
    bytes_tmp: int
    created_at: datetime
    started_at: datetime | None
    finished_at: datetime | None
