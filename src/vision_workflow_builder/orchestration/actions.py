"""Action rows: small features used inside block screens, recorded next to block runs.

An action row is a ``block_runs`` row with ``kind = action`` (docs/design/13-slice1-contracts.md §2.4,
§7.1). It records a use, it does not run anything: the row is written ``done`` at once, with no activity,
no fingerprint, no run folder and no artifact rows. Today's only action is ``export_prediction_results``;
the export endpoints of ``/predictions/{id}`` stay and the screen posts the action when the user exports.

Conventions: ``block_type`` and ``block_version`` hold the block type that owns the action and its
contract version (``predict``, 1), whether or not a canvas ``block_id`` is given; the validated
parameters are kept in ``outputs["params"]`` and hashed into ``params_hash``.
"""

from collections.abc import Callable, Mapping
from dataclasses import dataclass
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from vision_workflow_builder.core.errors import AppError
from vision_workflow_builder.orchestration.run_files import unused_short_id
from vision_workflow_builder.pipeline.run_states import BlockRunKind, BlockRunState
from vision_workflow_builder.projects.service import load_active_project
from vision_workflow_builder.storage.base import utc_now
from vision_workflow_builder.storage.pagination import DEFAULT_LIMIT, Page, paginate
from vision_workflow_builder.storage.run_tables import BlockRun
from vision_workflow_builder.workflow.hashing import hash_json

ACTION_NOT_FOUND = "action_not_found"
VALIDATION_ERROR = "validation_error"
EXPORT_PREDICTION_RESULTS = "export_prediction_results"
EXPORT_FORMATS = ("csv", "jsonl")
MAX_ID_LENGTH = 200
SORTABLE = {"created_at": BlockRun.created_at}


@dataclass(frozen=True)
class ActionSpec:
    """What the application knows about one action.

    Attributes:
        block_type: Block type that owns the action, stored in ``block_type``.
        block_version: Contract version of that block type, stored in ``block_version``.
        clean: Checks and normalises the request parameters; raises ``AppError`` when they are not valid.
    """

    block_type: str
    block_version: int
    clean: Callable[[Mapping[str, Any]], dict[str, Any]]


def invalid(field: str, detail: str) -> AppError:
    """Build the error of a parameter that is not valid.

    Args:
        field: Parameter name.
        detail: English explanation.

    Returns:
        A ``validation_error`` naming the parameter.
    """
    return AppError(VALIDATION_ERROR, {"field": f"params.{field}"}, detail)


def clean_export_params(params: Mapping[str, Any]) -> dict[str, Any]:
    """Check the parameters of the export of prediction results.

    Args:
        params: Request parameters: ``activity_id`` of the prediction and the export ``format``.

    Returns:
        The two parameters, nothing else.

    Raises:
        AppError: With ``validation_error`` when one is missing or has a wrong value.
    """
    activity_id = params.get("activity_id")
    if not isinstance(activity_id, str) or not 0 < len(activity_id) <= MAX_ID_LENGTH:
        raise invalid("activity_id", "activity_id must be the id of a prediction")
    export_format = params.get("format")
    if export_format not in EXPORT_FORMATS:
        raise invalid("format", f"format must be one of {', '.join(EXPORT_FORMATS)}")
    return {"activity_id": activity_id, "format": export_format}


ACTIONS: Mapping[str, ActionSpec] = {
    EXPORT_PREDICTION_RESULTS: ActionSpec("predict", 1, clean_export_params),
}
"""Known actions by name."""


def record_action(
    session: Session, project_id: str, name: str, block_id: str | None, params: Mapping[str, Any]
) -> BlockRun:
    """Write the action row of one use of an action.

    Args:
        session: Write session; the caller commits.
        project_id: Project the action was used in.
        name: Action name.
        block_id: Canvas node whose screen the action was used in, if any.
        params: Request parameters.

    Returns:
        The new row, state ``done``, with no activity, fingerprint, run folder or artifacts.

    Raises:
        ProjectError: With ``project_not_found`` or ``project_archived``.
        AppError: With ``action_not_found`` for an unknown name, or ``validation_error``.
    """
    load_active_project(session, project_id)
    spec = ACTIONS.get(name)
    if spec is None:
        raise AppError(ACTION_NOT_FOUND, {"action": name}, f"unknown action {name!r}")
    if block_id is not None and not 0 < len(block_id) <= MAX_ID_LENGTH:
        raise invalid("block_id", "block_id must be a node id")
    cleaned = spec.clean(params)
    now = utc_now()
    row = BlockRun(
        id=unused_short_id(session, BlockRun),
        project_id=project_id,
        kind=BlockRunKind.ACTION.value,
        block_id=block_id,
        block_type=spec.block_type,
        block_version=spec.block_version,
        action=name,
        state=BlockRunState.DONE.value,
        params_hash=hash_json(cleaned),
        outputs={"params": cleaned},
        created_at=now,
        started_at=now,
        finished_at=now,
    )
    session.add(row)
    session.flush()
    return row


def list_run_rows(
    session: Session,
    project_id: str,
    *,
    block_id: str | None = None,
    kind: BlockRunKind | None = None,
    limit: int = DEFAULT_LIMIT,
    cursor: str | None = None,
) -> Page:
    """List the block runs and action rows of a project together, newest first.

    The run-history endpoint (B8a) uses this query; ``kind`` narrows it to one of the two.

    Args:
        session: Read session.
        project_id: Project identifier.
        block_id: Only rows of this canvas node.
        kind: Only block runs or only action rows.
        limit: Page size.
        cursor: Cursor from the previous page.

    Returns:
        The page of ``BlockRun`` rows.
    """
    query = select(BlockRun).where(BlockRun.project_id == project_id)
    if block_id is not None:
        query = query.where(BlockRun.block_id == block_id)
    if kind is not None:
        query = query.where(BlockRun.kind == kind.value)
    return paginate(
        session,
        query,
        id_column=BlockRun.id,
        sortable=SORTABLE,
        sort="created_at",
        descending=True,
        limit=limit,
        cursor=cursor,
    )
