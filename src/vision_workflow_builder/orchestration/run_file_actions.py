"""Sizes and removal of a block run's files: dependents, Clear temporary files, delete outputs and inputs.

Contract: docs/design/13-slice1-contracts.md §3 and §7.1 (B9). Removal is refused while the run, or a
block run that read it, is active. Deleting the output files of a done Predict run moves it to
``output_removed``; a consumer then reads a different (or no) upstream run, so its fingerprint inputs
change and it shows ``stale`` (``pipeline/staleness.py``): no extra write is needed. Import offers no
output deletion, its output is the project's data.

The size totals and the removal of one role are adapted from karemdm/continuous-learning (Apache-2.0),
``ml/core/cleanup.py``; the file work itself is in ``orchestration/run_files.py``.
"""

from dataclasses import dataclass
from pathlib import Path

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from vision_workflow_builder.core.errors import AppError
from vision_workflow_builder.orchestration.run_files import ArtifactRole, refresh_sizes, remove_role_files
from vision_workflow_builder.orchestration.state import load_block_run
from vision_workflow_builder.pipeline.run_states import (
    ACTIVE_BLOCK_RUN_STATES,
    BlockRunKind,
    BlockRunState,
    check_move,
)
from vision_workflow_builder.pipeline.staleness import PREDICT_BLOCK
from vision_workflow_builder.projects.service import load_active_project, load_project
from vision_workflow_builder.storage.project_tables import Item, Task
from vision_workflow_builder.storage.run_tables import BlockRun, BlockRunInput

BLOCK_RUN_ACTIVE = "block_run_active"
OUTPUT_NOT_DELETABLE = "run_output_not_deletable"
RUN_FILES_BUSY = "run_files_busy"
VALIDATION_ERROR = "validation_error"
DELETABLE_OUTPUT_BLOCKS = frozenset({PREDICT_BLOCK})
"""Block types whose output files may be deleted; Import's output is the project's data."""
ACTIVE_VALUES = frozenset(state.value for state in ACTIVE_BLOCK_RUN_STATES)


@dataclass(frozen=True)
class Dependent:
    """A block run that read the output of another.

    Attributes:
        block_run_id: The reading run.
        block_id: Its canvas node, if any.
        kind: ``block`` or ``action``.
    """

    block_run_id: str
    block_id: str | None
    kind: str


@dataclass(frozen=True)
class StorageTotals:
    """What a project's runs and data take on disk.

    Attributes:
        bytes_input: Cached size of the resolved-input files of every run.
        bytes_output: Cached size of the output files of every run.
        bytes_tmp: Cached size of the temporary files of every run.
        bytes_items: Size of the item blobs the project's tasks use (one count per distinct blob).
    """

    bytes_input: int
    bytes_output: int
    bytes_tmp: int
    bytes_items: int


def dependent_rows(session: Session, block_run_id: str) -> list[BlockRun]:
    """Find the block runs that read a run, oldest first.

    Args:
        session: Open session.
        block_run_id: The upstream run.

    Returns:
        Each reading run once, even when it reads through several ports.
    """
    return list(
        session.scalars(
            select(BlockRun)
            .where(
                BlockRun.id.in_(
                    select(BlockRunInput.block_run_id).where(
                        BlockRunInput.upstream_block_run_id == block_run_id
                    )
                )
            )
            .order_by(BlockRun.created_at, BlockRun.id)
        )
    )


def list_dependents(session: Session, project_id: str, block_run_id: str) -> list[Dependent]:
    """List the runs that read the output of a block run.

    Args:
        session: Read session.
        project_id: Project identifier.
        block_run_id: The upstream run.

    Returns:
        Its dependents, oldest first.

    Raises:
        ProjectError: With ``project_not_found``.
        AppError: With ``block_run_not_found``.
    """
    load_block_run(session, project_id, block_run_id)
    return [Dependent(row.id, row.block_id, row.kind) for row in dependent_rows(session, block_run_id)]


def project_storage(session: Session, project_id: str) -> StorageTotals:
    """Add up the sizes a project's runs and items take.

    Args:
        session: Read session.
        project_id: Project identifier.

    Returns:
        The totals; run sizes are the cached ones on the rows.

    Raises:
        ProjectError: With ``project_not_found``.
    """
    load_project(session, project_id)
    runs = session.execute(
        select(
            func.coalesce(func.sum(BlockRun.bytes_input), 0),
            func.coalesce(func.sum(BlockRun.bytes_output), 0),
            func.coalesce(func.sum(BlockRun.bytes_tmp), 0),
        ).where(BlockRun.project_id == project_id)
    ).one()
    blobs = (
        select(Item.blob_hash, func.max(Item.size_bytes).label("size"))
        .join(Task, Task.id == Item.task_id)
        .where(Task.project_id == project_id)
        .group_by(Item.blob_hash)
        .subquery()
    )
    items = session.scalar(select(func.coalesce(func.sum(blobs.c.size), 0))) or 0
    return StorageTotals(int(runs[0]), int(runs[1]), int(runs[2]), int(items))


def check_removable(session: Session, row: BlockRun) -> None:
    """Refuse a removal on an action row or while the run or one of its dependents is active.

    Args:
        session: Open session.
        row: The block run.

    Raises:
        AppError: ``validation_error`` for an action row; ``block_run_active`` (with the active run's
            id) while the run or a dependent has not finished.
    """
    if row.kind != BlockRunKind.BLOCK.value:
        raise AppError(VALIDATION_ERROR, {"block_run_id": row.id}, "an action row has no run files")
    for other in [row, *dependent_rows(session, row.id)]:
        if other.state in ACTIVE_VALUES:
            raise AppError(
                BLOCK_RUN_ACTIVE,
                {"block_run_id": other.id, "block_id": other.block_id},
                f"block run {other.id} has not finished",
            )


def remove_files(
    session: Session, workspace: Path, project_id: str, block_run_id: str, role: ArtifactRole
) -> BlockRun:
    """Delete one role's files of a block run after the checks every removal shares.

    Args:
        session: Write session.
        workspace: Workspace folder.
        project_id: Project identifier.
        block_run_id: The run.
        role: Which files to delete.

    Returns:
        The run, with its sizes updated.

    Raises:
        ProjectError: ``project_not_found`` or ``project_archived``.
        AppError: ``block_run_not_found``, ``validation_error``, ``block_run_active`` or
            ``run_files_busy`` when another program holds a file open (what could be deleted is gone).
    """
    load_active_project(session, project_id)
    row = load_block_run(session, project_id, block_run_id)
    check_removable(session, row)
    try:
        remove_role_files(session, workspace, row, role)
    except OSError as error:
        refresh_sizes(session, workspace, row)
        raise AppError(RUN_FILES_BUSY, {"block_run_id": row.id}, str(error)) from error
    return row


def clear_tmp(session: Session, workspace: Path, project_id: str, block_run_id: str) -> BlockRun:
    """Clear the temporary files of a block run (13 §3).

    Args:
        session: Write session.
        workspace: Workspace folder.
        project_id: Project identifier.
        block_run_id: The run.

    Returns:
        The run, ``bytes_tmp`` 0.
    """
    return remove_files(session, workspace, project_id, block_run_id, ArtifactRole.TMP)


def delete_input(session: Session, workspace: Path, project_id: str, block_run_id: str) -> BlockRun:
    """Delete the resolved-input file of a block run; Import's source folder is never touched.

    Args:
        session: Write session.
        workspace: Workspace folder.
        project_id: Project identifier.
        block_run_id: The run.

    Returns:
        The run, ``bytes_input`` 0.
    """
    return remove_files(session, workspace, project_id, block_run_id, ArtifactRole.INPUT)


def delete_output(session: Session, workspace: Path, project_id: str, block_run_id: str) -> BlockRun:
    """Delete the output files of a Predict run; a done run becomes ``output_removed``.

    Args:
        session: Write session.
        workspace: Workspace folder.
        project_id: Project identifier.
        block_run_id: The run.

    Returns:
        The run; its readers turn stale because they no longer read a done run of this block.

    Raises:
        AppError: ``run_output_not_deletable`` for a block whose output is the project's data, plus the
            errors of ``remove_files``.
    """
    row = load_block_run(session, project_id, block_run_id)
    if row.block_type not in DELETABLE_OUTPUT_BLOCKS:
        raise AppError(OUTPUT_NOT_DELETABLE, {"block_type": row.block_type}, "this output is project data")
    remove_files(session, workspace, project_id, block_run_id, ArtifactRole.OUTPUT)
    if row.state == BlockRunState.DONE.value:
        row.state = check_move(BlockRunState.DONE, BlockRunState.OUTPUT_REMOVED).value
    return row
