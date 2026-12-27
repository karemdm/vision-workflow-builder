"""Endpoints that read the pipeline state, the pipeline run history and the block runs of a project.

Routes of docs/design/13-slice1-contracts.md §7.1 (B8a): ``GET …/pipeline/state``, ``GET …/pipeline/runs``
and ``…/runs/{run_id}``, ``GET …/block-runs`` and ``…/block-runs/{id}``. Handlers are plain functions so
FastAPI runs them in a worker thread. Errors become the ``{code, detail, params}`` envelope: 404
``project_not_found``, ``pipeline_run_not_found`` or ``block_run_not_found``, 400 ``invalid_cursor``.
"""

from functools import partial
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from vision_workflow_builder.orchestration.state import (
    block_run_detail,
    list_block_runs,
    list_pipeline_runs,
    pipeline_run_detail,
    pipeline_state,
)
from vision_workflow_builder.pipeline.run_states import BlockRunKind
from vision_workflow_builder.storage.pagination import DEFAULT_LIMIT, MAX_LIMIT, Page
from vision_workflow_builder.web.action_schemas import RunRowResponse
from vision_workflow_builder.web.database import WorkspaceDatabase
from vision_workflow_builder.web.dependencies import get_database
from vision_workflow_builder.web.pipeline_state_schemas import (
    ArtifactResponse,
    BlockRunDetailResponse,
    PipelineRunDetailResponse,
    PipelineRunResponse,
    PipelineStateResponse,
    RunInputResponse,
    run_row,
)
from vision_workflow_builder.web.project_schemas import Paged

router = APIRouter(prefix="/api/v1/projects/{project_id}", tags=["pipeline-state"])
Database = Annotated[WorkspaceDatabase, Depends(get_database)]
Limit = Annotated[int, Query(ge=1, le=MAX_LIMIT)]


def paged(page: Page, items: list[Any]) -> Paged[Any]:
    """Build a response page from a service page and its converted items.

    Args:
        page: The service page (cursor and totals).
        items: Its items, converted.

    Returns:
        The response page.
    """
    return Paged[Any](
        items=items, next_cursor=page.next_cursor, total=page.total, total_is_estimate=page.total_is_estimate
    )


def read_state(session: Session, project_id: str) -> PipelineStateResponse:
    """Read and convert the pipeline state.

    Args:
        session: Read session.
        project_id: Identifier of the project.

    Returns:
        The response.
    """
    return PipelineStateResponse.model_validate(pipeline_state(session, project_id), from_attributes=True)


def read_pipeline_runs(session: Session, project_id: str, limit: int, cursor: str | None) -> Paged[Any]:
    """Read and convert one page of pipeline runs.

    Args:
        session: Read session.
        project_id: Identifier of the project.
        limit: Page size.
        cursor: Cursor from the previous page.

    Returns:
        The response page.
    """
    page = list_pipeline_runs(session, project_id, limit=limit, cursor=cursor)
    return paged(page, [PipelineRunResponse.model_validate(row, from_attributes=True) for row in page.items])


def read_pipeline_run(session: Session, project_id: str, run_id: str) -> PipelineRunDetailResponse:
    """Read and convert one pipeline run with its block runs.

    Args:
        session: Read session.
        project_id: Identifier of the project.
        run_id: The pipeline run.

    Returns:
        The response.
    """
    detail = pipeline_run_detail(session, project_id, run_id)
    base = PipelineRunResponse.model_validate(detail.run, from_attributes=True)
    return PipelineRunDetailResponse(
        **base.model_dump(), block_runs=[run_row(live) for live in detail.block_runs]
    )


def read_block_runs(
    session: Session,
    project_id: str,
    block_id: str | None,
    kind: BlockRunKind | None,
    limit: int,
    cursor: str | None,
) -> Paged[Any]:
    """Read and convert one page of block runs and action rows.

    Args:
        session: Read session.
        project_id: Identifier of the project.
        block_id: Only rows of this canvas node.
        kind: Only block runs or only action rows.
        limit: Page size.
        cursor: Cursor from the previous page.

    Returns:
        The response page.
    """
    page = list_block_runs(session, project_id, block_id=block_id, kind=kind, limit=limit, cursor=cursor)
    return paged(page, [run_row(live) for live in page.items])


def read_block_run(session: Session, project_id: str, block_run_id: str) -> BlockRunDetailResponse:
    """Read and convert one block run with its artifacts and inputs.

    Args:
        session: Read session.
        project_id: Identifier of the project.
        block_run_id: The row id.

    Returns:
        The response.
    """
    detail = block_run_detail(session, project_id, block_run_id)
    return BlockRunDetailResponse(
        **run_row(detail.run).model_dump(),
        artifacts=[ArtifactResponse.model_validate(row, from_attributes=True) for row in detail.artifacts],
        inputs=[RunInputResponse.model_validate(row, from_attributes=True) for row in detail.inputs],
    )


@router.get("/pipeline/state")
def get_pipeline_state(project_id: str, database: Database) -> PipelineStateResponse:
    """Read the state of every block of the latest canvas.

    Args:
        project_id: Identifier of the project.
        database: Workspace database.

    Returns:
        The canvas version, the ``store_revision``, the block states and the pipeline run in progress.
    """
    return database.read(partial(read_state, project_id=project_id))


@router.get("/pipeline/runs")
def get_pipeline_runs(
    project_id: str, database: Database, limit: Limit = DEFAULT_LIMIT, cursor: str | None = None
) -> Paged[PipelineRunResponse]:
    """List the pipeline runs of a project, newest first.

    Args:
        project_id: Identifier of the project.
        database: Workspace database.
        limit: Page size.
        cursor: Cursor from the previous page.

    Returns:
        The page.
    """
    return database.read(partial(read_pipeline_runs, project_id=project_id, limit=limit, cursor=cursor))


@router.get("/pipeline/runs/{run_id}")
def get_pipeline_run(project_id: str, run_id: str, database: Database) -> PipelineRunDetailResponse:
    """Read one pipeline run with its block runs.

    Args:
        project_id: Identifier of the project.
        run_id: The pipeline run.
        database: Workspace database.

    Returns:
        The run and its block runs, oldest first.
    """
    return database.read(partial(read_pipeline_run, project_id=project_id, run_id=run_id))


@router.get("/block-runs")
def get_block_runs(
    project_id: str,
    database: Database,
    block_id: str | None = None,
    kind: BlockRunKind | None = None,
    limit: Limit = DEFAULT_LIMIT,
    cursor: str | None = None,
) -> Paged[RunRowResponse]:
    """List the block runs and action rows of a project together, newest first.

    Args:
        project_id: Identifier of the project.
        database: Workspace database.
        block_id: Only rows of this canvas node.
        kind: Only ``block`` runs or only ``action`` rows.
        limit: Page size.
        cursor: Cursor from the previous page.

    Returns:
        The page, each row with the state it shows now.
    """
    return database.read(
        partial(
            read_block_runs, project_id=project_id, block_id=block_id, kind=kind, limit=limit, cursor=cursor
        )
    )


@router.get("/block-runs/{block_run_id}")
def get_block_run(project_id: str, block_run_id: str, database: Database) -> BlockRunDetailResponse:
    """Read one block run or action row with its artifacts, sizes and resolved inputs.

    Args:
        project_id: Identifier of the project.
        block_run_id: The row id.
        database: Workspace database.

    Returns:
        The run with its artifacts and inputs.
    """
    return database.read(partial(read_block_run, project_id=project_id, block_run_id=block_run_id))
