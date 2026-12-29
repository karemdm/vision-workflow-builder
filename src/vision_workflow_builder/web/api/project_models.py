"""Endpoints of the models a project uses: list, link, remove from the project and read the implicit graph.

Handlers are plain functions so FastAPI runs them in worker threads. Domain errors become the
``{code, detail, params}`` envelope through the app's handlers.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Response

from vision_workflow_builder.blocks._registry import predict_implicit_graph
from vision_workflow_builder.models.project_links import ProjectModelService
from vision_workflow_builder.web.database import WorkspaceDatabase
from vision_workflow_builder.web.dependencies import get_block_registry, get_database
from vision_workflow_builder.web.model_schemas import ImplicitGraphResponse, ModelResponse
from vision_workflow_builder.workflow.registry import BlockRegistry

router = APIRouter(prefix="/api/v1/projects/{project_id}/models", tags=["project models"])
LINKS = ProjectModelService()
Database = Annotated[WorkspaceDatabase, Depends(get_database)]
Blocks = Annotated[BlockRegistry, Depends(get_block_registry)]


@router.get("")
def list_project_models(project_id: str, database: Database) -> list[ModelResponse]:
    """List the models linked to a project, oldest link first.

    Args:
        project_id: Identifier of the project.
        database: Workspace database.

    Returns:
        The linked models (404 ``project_not_found`` for an unknown project).
    """
    views = database.read(lambda session: LINKS.list_models(session, project_id))
    return [ModelResponse.model_validate(view, from_attributes=True) for view in views]


@router.put("/{model_id}", status_code=201)
def link_model(project_id: str, model_id: str, database: Database, response: Response) -> ModelResponse:
    """Link a workspace model to an active project.

    Args:
        project_id: Identifier of the project.
        model_id: Identifier of the model.
        database: Workspace database.
        response: Response, used to answer 200 when the link already existed.

    Returns:
        The model: 201 for a new link, 200 for an existing one; 404 ``model_not_found`` or
        ``project_not_found``, 409 ``project_archived``.
    """
    view, created = database.write(lambda session: LINKS.link(session, project_id, model_id))
    if not created:
        response.status_code = 200
    return ModelResponse.model_validate(view, from_attributes=True)


@router.delete("/{model_id}", status_code=204)
def remove_model(project_id: str, model_id: str, database: Database) -> Response:
    """Remove a model from a project; the workspace model and its file stay.

    Args:
        project_id: Identifier of the project.
        model_id: Identifier of the model.
        database: Workspace database.

    Returns:
        An empty 204; 409 ``model_in_use`` (with ``blocks``) while a block of the latest workflow picks
        the model, 404 ``model_not_found`` or ``project_not_found``, 409 ``project_archived``.
    """
    database.write(lambda session: LINKS.unlink(session, project_id, model_id))
    return Response(status_code=204)


@router.get("/{model_id}/implicit-graph")
def read_implicit_graph(
    project_id: str, model_id: str, database: Database, blocks: Blocks
) -> ImplicitGraphResponse:
    """Give the implicit item graph a Predict block runs with this model (the same one a run pins).

    Args:
        project_id: Identifier of the project.
        model_id: Identifier of a model linked to the project.
        database: Workspace database.
        blocks: Block registry the graph is validated against.

    Returns:
        The canonical document, its hash and the dropped model classes; 422 ``predict_no_model`` for a
        model the project does not use, ``predict_needs_graph`` for a zero-shot model and
        ``predict_no_class_match`` when no model class names a project class.
    """
    graph = database.read(lambda session: predict_implicit_graph(session, project_id, model_id, blocks))
    return ImplicitGraphResponse(
        document=graph.document, content_hash=graph.content_hash, dropped_classes=list(graph.dropped_classes)
    )
