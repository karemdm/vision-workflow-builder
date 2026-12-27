"""Endpoints for the files of a block run, and the storage totals of a project.

Routes of docs/design/13-slice1-contracts.md §7.1 (B9): dependents, storage totals, Clear temporary files,
delete output files and delete input files.

Handlers are plain functions so FastAPI runs them in a worker thread. Errors become the
``{code, detail, params}`` envelope: 404 ``project_not_found`` or ``block_run_not_found``, 409
``project_archived``, ``block_run_active``, ``run_output_not_deletable`` or ``run_files_busy``, 422
``validation_error`` (an action row has no files).
"""

from collections.abc import Callable
from functools import partial
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from vision_workflow_builder.core.config import Settings
from vision_workflow_builder.orchestration.run_file_actions import (
    clear_tmp,
    delete_input,
    delete_output,
    list_dependents,
    project_storage,
)
from vision_workflow_builder.orchestration.state import live_run
from vision_workflow_builder.storage.run_tables import BlockRun
from vision_workflow_builder.web.action_schemas import RunRowResponse
from vision_workflow_builder.web.block_run_file_schemas import DependentResponse, StorageResponse
from vision_workflow_builder.web.database import WorkspaceDatabase
from vision_workflow_builder.web.dependencies import get_database, get_settings
from vision_workflow_builder.web.pipeline_state_schemas import run_row

router = APIRouter(prefix="/api/v1/projects/{project_id}", tags=["block-run-files"])
Database = Annotated[WorkspaceDatabase, Depends(get_database)]
AppSettings = Annotated[Settings, Depends(get_settings)]
Removal = Callable[[Session, Path, str, str], BlockRun]


def remove(
    database: WorkspaceDatabase, settings: Settings, removal: Removal, project_id: str, block_run_id: str
) -> RunRowResponse:
    """Run one removal in the writer and describe the run afterwards.

    Args:
        database: Workspace database.
        settings: Application settings (the workspace folder).
        removal: ``clear_tmp``, ``delete_output`` or ``delete_input``.
        project_id: Identifier of the project.
        block_run_id: The block run.

    Returns:
        The run row with its new state and sizes.
    """
    return database.write(
        lambda session: run_row(
            live_run(removal(session, settings.workspace_dir, project_id, block_run_id), None)
        )
    )


@router.get("/block-runs/{block_run_id}/dependents")
def get_dependents(project_id: str, block_run_id: str, database: Database) -> list[DependentResponse]:
    """List the block runs that read the output of a run.

    Args:
        project_id: Identifier of the project.
        block_run_id: The upstream run.
        database: Workspace database.

    Returns:
        The dependents, oldest first.
    """
    found = database.read(partial(list_dependents, project_id=project_id, block_run_id=block_run_id))
    return [DependentResponse.model_validate(item, from_attributes=True) for item in found]


@router.post("/block-runs/{block_run_id}/files/clear-tmp")
def post_clear_tmp(
    project_id: str, block_run_id: str, database: Database, settings: AppSettings
) -> RunRowResponse:
    """Clear the temporary files of a block run.

    Args:
        project_id: Identifier of the project.
        block_run_id: The run.
        database: Workspace database.
        settings: Application settings.

    Returns:
        The run with its new sizes.
    """
    return remove(database, settings, clear_tmp, project_id, block_run_id)


@router.post("/block-runs/{block_run_id}/files/delete-output")
def post_delete_output(
    project_id: str, block_run_id: str, database: Database, settings: AppSettings
) -> RunRowResponse:
    """Delete the output files of a Predict run; its readers turn stale.

    Args:
        project_id: Identifier of the project.
        block_run_id: The run.
        database: Workspace database.
        settings: Application settings.

    Returns:
        The run, ``output_removed`` when it was done.
    """
    return remove(database, settings, delete_output, project_id, block_run_id)


@router.post("/block-runs/{block_run_id}/files/delete-input")
def post_delete_input(
    project_id: str, block_run_id: str, database: Database, settings: AppSettings
) -> RunRowResponse:
    """Delete the resolved-input file of a block run.

    Args:
        project_id: Identifier of the project.
        block_run_id: The run.
        database: Workspace database.
        settings: Application settings.

    Returns:
        The run with its new sizes.
    """
    return remove(database, settings, delete_input, project_id, block_run_id)


@router.get("/storage")
def get_storage(project_id: str, database: Database) -> StorageResponse:
    """Give the sizes of a project's run files and items.

    Args:
        project_id: Identifier of the project.
        database: Workspace database.

    Returns:
        The input, output, temporary and item totals in bytes.
    """
    return StorageResponse.model_validate(
        database.read(partial(project_storage, project_id=project_id)), from_attributes=True
    )
