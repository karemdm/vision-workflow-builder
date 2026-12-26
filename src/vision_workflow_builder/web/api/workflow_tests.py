"""Test on a sample endpoint: run a workflow document, saved or not, on one item from the editor.

The handler is a plain function so FastAPI runs it in a worker thread. Domain errors become the
``{code, detail, params}`` envelope through the app's exception handlers. The result is read with the
prediction results endpoints (``/api/v1/predictions/{activity_id}/results/{item_id}``).
"""

from typing import Annotated

from fastapi import APIRouter, Depends

from vision_workflow_builder.activities.runner import ActivityRunner
from vision_workflow_builder.storage.blobs import BlobStore
from vision_workflow_builder.tasks.workflow_tests import submit_workflow_test
from vision_workflow_builder.web.api.activities import ActivityResponse, to_response
from vision_workflow_builder.web.database import WorkspaceDatabase
from vision_workflow_builder.web.dependencies import (
    get_activity_runner,
    get_blob_store,
    get_block_registry,
    get_database,
)
from vision_workflow_builder.web.workflow_schemas import SampleTestRequest
from vision_workflow_builder.workflow.registry import BlockRegistry

router = APIRouter(prefix="/api/v1/projects/{project_id}/workflow", tags=["workflow"])
Database = Annotated[WorkspaceDatabase, Depends(get_database)]
Runner = Annotated[ActivityRunner, Depends(get_activity_runner)]
Blobs = Annotated[BlobStore, Depends(get_blob_store)]
Blocks = Annotated[BlockRegistry, Depends(get_block_registry)]


@router.post("/test", status_code=202)
def start_test(
    project_id: str, body: SampleTestRequest, database: Database, runner: Runner, blobs: Blobs, blocks: Blocks
) -> ActivityResponse:
    """Queue a test of a workflow document on one item, with interactive priority.

    No version is saved. An invalid document answers 422 ``workflow_invalid`` (the issues in
    ``params.issues``); an item outside the project 422 ``validation_error``; an archived project 409
    ``project_archived``; a Detect block naming an unknown model 404 ``model_not_found``.

    Args:
        project_id: Identifier of the project.
        body: The document, the item and the version the draft started from.
        database: Workspace database.
        runner: Activity runner.
        blobs: Blob store.
        blocks: Registry of block types and versions.

    Returns:
        The waiting ``workflow.test`` activity; its params hold ``item_id``, ``item_count``,
        ``workflow_hash`` and ``base_number``.
    """
    activity = database.read(
        lambda session: submit_workflow_test(
            runner, session, blobs, blocks, project_id, body.document, body.item_id, body.base_number
        )
    )
    return to_response(activity)
