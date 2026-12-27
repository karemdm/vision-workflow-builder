"""Endpoint that records the use of an action as an action row (docs/design/13-slice1-contracts.md §7.1).

The handler is a plain function so FastAPI runs it in a worker thread. Errors become the
``{code, detail, params}`` envelope: 404 ``project_not_found`` or ``action_not_found``, 409
``project_archived``, 422 ``validation_error``.
"""

from typing import Annotated

from fastapi import APIRouter, Depends

from vision_workflow_builder.orchestration.actions import record_action
from vision_workflow_builder.web.action_schemas import ActionRequest, RunRowResponse
from vision_workflow_builder.web.database import WorkspaceDatabase
from vision_workflow_builder.web.dependencies import get_database

router = APIRouter(prefix="/api/v1/projects/{project_id}/actions", tags=["actions"])
Database = Annotated[WorkspaceDatabase, Depends(get_database)]


@router.post("/{name}", status_code=201)
def post_action(project_id: str, name: str, body: ActionRequest, database: Database) -> RunRowResponse:
    """Record one use of an action in a project.

    Args:
        project_id: Identifier of the project.
        name: Action name, for example ``export_prediction_results``.
        body: Canvas node and parameters of the use.
        database: Workspace database.

    Returns:
        The action row (201).
    """
    row = database.write(
        lambda session: RunRowResponse.model_validate(
            record_action(session, project_id, name, body.block_id, body.params), from_attributes=True
        )
    )
    return row
