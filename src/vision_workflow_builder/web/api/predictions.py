"""Prediction endpoint: start a ``workflow.run`` over imported data.

Handlers are plain functions so FastAPI runs them in worker threads. Domain errors become the
``{code, detail, params}`` envelope through the app's exception handlers.
"""

from typing import Annotated

from fastapi import APIRouter, Depends

from vision_workflow_builder.activities.runner import ActivityRunner
from vision_workflow_builder.storage.blobs import BlobStore
from vision_workflow_builder.tasks.predictions import submit_prediction
from vision_workflow_builder.web.api.activities import ActivityResponse, to_response
from vision_workflow_builder.web.database import WorkspaceDatabase
from vision_workflow_builder.web.dependencies import get_activity_runner, get_blob_store, get_database
from vision_workflow_builder.web.prediction_schemas import PredictionRequest

router = APIRouter(prefix="/api/v1/projects/{project_id}/predictions", tags=["predictions"])
Database = Annotated[WorkspaceDatabase, Depends(get_database)]
Runner = Annotated[ActivityRunner, Depends(get_activity_runner)]
Blobs = Annotated[BlobStore, Depends(get_blob_store)]


@router.post("", status_code=202)
def start_prediction(
    project_id: str, body: PredictionRequest, database: Database, runner: Runner, blobs: Blobs
) -> ActivityResponse:
    """Queue a prediction: run a saved workflow version over a task, a job or picked items.

    The server resolves the scope to item ids. A version without an Output block answers 422
    ``prediction_no_output``; an unknown version 404 ``workflow_version_not_found``; an archived
    project 409 ``project_archived``; an empty scope 422. The priority is always normal.

    Args:
        project_id: Identifier of the project.
        body: The scope and the optional version number.
        database: Workspace database.
        runner: Activity runner.
        blobs: Blob store.

    Returns:
        The waiting ``workflow.run`` activity; its params hold ``workflow_version``, ``item_count``
        and ``scope``.
    """
    scope = body.scope
    activity = database.read(
        lambda session: submit_prediction(
            runner,
            session,
            blobs,
            project_id,
            body.version_number,
            scope.kind,
            scope.task_id,
            scope.job_id,
            scope.item_ids,
        )
    )
    return to_response(activity)
