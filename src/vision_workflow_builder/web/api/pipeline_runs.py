"""Endpoints that run the canvas, preview a run's plan and cancel pipeline runs and block runs.

Routes of docs/design/13-slice1-contracts.md §7.1 (B8b): ``POST …/pipeline/runs`` (a dry run answers the
plan with 200, a run answers the pipeline run with 202), ``POST …/pipeline/runs/{run_id}/cancel`` (Stop) and
``POST …/block-runs/{id}/cancel``. Handlers are plain functions so FastAPI runs them in a worker thread.

A run is planned and refused twice: once on a read session, after which the block services check it outside
the writer and outside that session (Predict reads the project's models, classes and items), and again in the
write that stores it, so two requests cannot both start a run (the single writer orders them). Errors use
the ``{code, detail, params}`` envelope; the refusals are listed in ``orchestration/planning.py``.
"""

from functools import partial
from typing import Annotated

from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session

from vision_workflow_builder.blocks._registry import PIPELINE_BLOCKS
from vision_workflow_builder.core.errors import AppError
from vision_workflow_builder.orchestration.orchestrator import Orchestrator
from vision_workflow_builder.orchestration.planning import (
    BlockCheck,
    RunPlan,
    RunRequest,
    block_checks,
    build_plan,
    run_block_checks,
)
from vision_workflow_builder.orchestration.run_start import (
    cancellable_block_run,
    cancellable_pipeline_run,
    write_pipeline_run,
)
from vision_workflow_builder.web.api.pipeline_state import read_block_run, read_pipeline_run
from vision_workflow_builder.web.database import WorkspaceDatabase
from vision_workflow_builder.web.dependencies import SERVICE_UNAVAILABLE, get_database, get_runtime
from vision_workflow_builder.web.pipeline_run_schemas import PlanResponse, RunPipelineRequest
from vision_workflow_builder.web.pipeline_state_schemas import (
    BlockRunDetailResponse,
    PipelineRunDetailResponse,
)
from vision_workflow_builder.web.runtime import WorkspaceRuntime

router = APIRouter(prefix="/api/v1/projects/{project_id}", tags=["pipeline-runs"])
Database = Annotated[WorkspaceDatabase, Depends(get_database)]
Runtime = Annotated[WorkspaceRuntime, Depends(get_runtime)]


def orchestrator_of(runtime: WorkspaceRuntime) -> Orchestrator:
    """Return the running orchestrator.

    Args:
        runtime: Started workspace runtime.

    Returns:
        Its orchestrator.

    Raises:
        AppError: With ``service_unavailable`` when it is not running.
    """
    if runtime.orchestrator is None:
        raise AppError(SERVICE_UNAVAILABLE, {"service": "orchestrator"}, "The orchestrator is not running")
    return runtime.orchestrator


def planned_checks(
    session: Session, project_id: str, request: RunRequest
) -> tuple[RunPlan, list[BlockCheck]]:
    """Plan a run on a read session and build what the block services check.

    Args:
        session: Read session.
        project_id: Identifier of the project.
        request: What was asked.

    Returns:
        The plan and its block checks.
    """
    plan = build_plan(session, project_id, request, PIPELINE_BLOCKS)
    return plan, block_checks(session, plan)


def start_run(session: Session, project_id: str, request: RunRequest, runtime: WorkspaceRuntime) -> str:
    """Plan again, refuse again and store the run (writer task).

    Args:
        session: Write session.
        project_id: Identifier of the project.
        request: What was asked.
        runtime: Started runtime (the workspace folder).

    Returns:
        The pipeline run id.
    """
    plan = build_plan(session, project_id, request, PIPELINE_BLOCKS)
    return write_pipeline_run(session, workspace=runtime.settings.workspace_dir, plan=plan)


@router.post("/pipeline/runs", status_code=202, response_model=PipelineRunDetailResponse | PlanResponse)
def run_pipeline(
    project_id: str, body: RunPipelineRequest, database: Database, runtime: Runtime, response: Response
) -> PipelineRunDetailResponse | PlanResponse:
    """Run blocks of the latest canvas, or answer the plan of such a run.

    Args:
        project_id: Identifier of the project.
        body: Canvas version, scope, blocks and whether this is a dry run.
        database: Workspace database.
        runtime: Started workspace runtime.
        response: Response, used to answer 200 for a dry run.

    Returns:
        The plan (dry run, 200) or the started pipeline run with its block runs (202).
    """
    request = body.to_request()
    plan, checks = database.read(partial(planned_checks, project_id=project_id, request=request))
    run_block_checks(checks, runtime.services)
    if body.dry_run:
        response.status_code = 200
        return PlanResponse.model_validate({"blocks": [entry.to_json() for entry in plan.entries]})
    orchestrator = orchestrator_of(runtime)
    run_id = database.write(partial(start_run, project_id=project_id, request=request, runtime=runtime))
    orchestrator.release(run_id)
    return database.read(partial(read_pipeline_run, project_id=project_id, run_id=run_id))


@router.post("/pipeline/runs/{run_id}/cancel")
def cancel_pipeline_run(
    project_id: str, run_id: str, database: Database, runtime: Runtime
) -> PipelineRunDetailResponse:
    """Stop a pipeline run: waiting block runs end at once, running ones are asked to cancel.

    Args:
        project_id: Identifier of the project.
        run_id: The pipeline run.
        database: Workspace database.
        runtime: Started workspace runtime.

    Returns:
        The pipeline run after the cancel was applied (it stays ``running`` until its activities end).
    """
    database.read(partial(cancellable_pipeline_run, project_id=project_id, pipeline_run_id=run_id))
    orchestrator_of(runtime).cancel_pipeline_run(run_id).result()
    return database.read(partial(read_pipeline_run, project_id=project_id, run_id=run_id))


@router.post("/block-runs/{block_run_id}/cancel")
def cancel_block_run(
    project_id: str, block_run_id: str, database: Database, runtime: Runtime
) -> BlockRunDetailResponse:
    """Cancel one block run; the block runs waiting for it end with ``upstream_cancelled``.

    Args:
        project_id: Identifier of the project.
        block_run_id: The block run.
        database: Workspace database.
        runtime: Started workspace runtime.

    Returns:
        The block run after the cancel was applied (a running one ends when its activity does).
    """
    database.read(partial(cancellable_block_run, project_id=project_id, block_run_id=block_run_id))
    orchestrator_of(runtime).cancel_block_run(block_run_id).result()
    return database.read(partial(read_block_run, project_id=project_id, block_run_id=block_run_id))
