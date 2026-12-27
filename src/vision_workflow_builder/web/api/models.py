"""Model registry endpoints: import a local ONNX detector, list and read models.

Handlers are plain functions so FastAPI runs them in worker threads: an import reads and hashes the
file and waits for the database commit. Domain errors become the ``{code, detail, params}`` envelope
through the app's handlers. As for data imports, any local path may be imported; ``get_model_roots``
is the one place to restrict it.
"""

from functools import partial
from pathlib import Path
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query

from vision_workflow_builder.models.project_links import link_imported
from vision_workflow_builder.models.service import ModelService, import_model
from vision_workflow_builder.storage.blobs import BlobStore
from vision_workflow_builder.storage.pagination import DEFAULT_LIMIT, MAX_LIMIT
from vision_workflow_builder.web.database import WorkspaceDatabase
from vision_workflow_builder.web.dependencies import get_blob_store, get_database
from vision_workflow_builder.web.model_schemas import ModelImportRequest, ModelResponse
from vision_workflow_builder.web.project_schemas import Paged, page_of

SortKey = Literal["name", "created_at"]
SortOrder = Literal["asc", "desc"]

router = APIRouter(prefix="/api/v1/models", tags=["models"])
MODELS = ModelService()
MAX_SEARCH_LENGTH = 100
MAX_ID_LENGTH = 64
Database = Annotated[WorkspaceDatabase, Depends(get_database)]
Blobs = Annotated[BlobStore, Depends(get_blob_store)]


def get_model_roots() -> tuple[Path, ...]:
    """Return the folders a model file must be inside.

    Returns:
        Empty: any local file is allowed (the server is local and single-user).
    """
    return ()


ModelRoots = Annotated[tuple[Path, ...], Depends(get_model_roots)]


@router.get("")
def list_models(
    database: Database,
    sort: SortKey = "created_at",
    order: SortOrder = "desc",
    limit: Annotated[int, Query(ge=1, le=MAX_LIMIT)] = DEFAULT_LIMIT,
    cursor: str | None = None,
    q: Annotated[str | None, Query(max_length=MAX_SEARCH_LENGTH)] = None,
) -> Paged[ModelResponse]:
    """List imported models with cursor pagination.

    Args:
        database: Workspace database.
        sort: Sort key.
        order: ``asc`` or ``desc``.
        limit: Page size.
        cursor: Cursor from the previous page.
        q: Keep only models whose name contains this text, ignoring case and accents.

    Returns:
        The page.
    """
    page = database.read(
        lambda session: MODELS.list_models(
            session, sort=sort, descending=order == "desc", limit=limit, cursor=cursor, q=q
        )
    )
    return page_of(page, ModelResponse)


@router.post("/import", status_code=201)
def import_model_file(
    body: ModelImportRequest,
    database: Database,
    blobs: Blobs,
    roots: ModelRoots,
    project_id: Annotated[str | None, Query(max_length=MAX_ID_LENGTH)] = None,
) -> ModelResponse:
    """Import a local ONNX model, and link it to a project when ``project_id`` is given.

    The link is written in the same transaction as the row, so a refused project (404
    ``project_not_found``, 409 ``project_archived``) leaves no model behind.

    Args:
        body: Path, optional name and class names.
        database: Workspace database.
        blobs: Blob store.
        roots: Folders the file must be inside (empty: any).
        project_id: Project that will use the model.

    Returns:
        The new model.
    """
    on_created = None if project_id is None else partial(link_imported, project_id)
    view = import_model(blobs, database.write, body.to_spec(), roots, on_created)
    return ModelResponse.model_validate(view, from_attributes=True)


@router.get("/{model_id}")
def get_model(model_id: str, database: Database) -> ModelResponse:
    """Read one model.

    Args:
        model_id: Identifier of the model.
        database: Workspace database.

    Returns:
        The model.
    """
    view = database.read(lambda session: MODELS.get(session, model_id))
    return ModelResponse.model_validate(view, from_attributes=True)
