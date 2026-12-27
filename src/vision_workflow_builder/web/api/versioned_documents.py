"""The five routes of a versioned document, built for one prefix (docs/design/13-slice1-contracts.md §9).

``POST /versions`` (save), ``GET /versions`` (list), ``GET /versions/latest``, ``GET /versions/{number}``
and ``POST /validate``. The workflow and canvas routers are two configurations: each gives its service
and two hooks, one that saves (with the checks of its kind) and one that validates a draft.

Handlers are plain methods so FastAPI runs them in worker threads: they wait for database commits.
Domain errors become the ``{code, detail, params}`` envelope through the app's exception handlers.
"""

from collections.abc import Callable
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, Path, Query, Request, Response
from pydantic import BaseModel
from sqlalchemy.orm import Session

from vision_workflow_builder.projects.models import DocumentVersionView
from vision_workflow_builder.projects.versioned_documents import VersionedDocumentService
from vision_workflow_builder.storage.pagination import DEFAULT_LIMIT, MAX_LIMIT
from vision_workflow_builder.web.database import WorkspaceDatabase
from vision_workflow_builder.web.dependencies import get_database
from vision_workflow_builder.web.project_schemas import Paged, page_of
from vision_workflow_builder.web.versioned_document_schemas import (
    MAX_NUMBER,
    SaveVersionRequest,
    ValidateRequest,
    VersionResponse,
    VersionSummary,
)

VersionSortKey = Literal["number", "created_at"]
SortOrder = Literal["asc", "desc"]
Database = Annotated[WorkspaceDatabase, Depends(get_database)]

SaveHook = Callable[[Session, str, SaveVersionRequest, Request], tuple[DocumentVersionView, bool]]
"""Saves a body on the write session: ``(session, project_id, body, request) -> (version, created)``."""
ValidateHook = Callable[[Session, str, dict[str, Any], Request], BaseModel]
"""Validates a draft on a read session: ``(session, project_id, document, request) -> response``."""


def version_response(view: DocumentVersionView) -> VersionResponse:
    """Convert a version view that carries its document into a response.

    Args:
        view: The view.

    Returns:
        The response.
    """
    return VersionResponse.model_validate(view, from_attributes=True)


class VersionedDocumentRoutes:
    """The handlers of one kind of versioned document."""

    def __init__(self, service: VersionedDocumentService, save: SaveHook, validate: ValidateHook) -> None:
        """Create the handlers.

        Args:
            service: Service of the kind (reads versions).
            save: Saves a body with the checks of the kind.
            validate: Validates a draft and builds the validate response.
        """
        self._service = service
        self._save = save
        self._validate = validate

    def save_version(
        self,
        project_id: str,
        body: SaveVersionRequest,
        database: Database,
        request: Request,
        response: Response,
    ) -> VersionResponse:
        """Save a document as the next version of an active project.

        Saving a document equal to the latest version adds nothing: that version is returned with 200
        instead of 201. Otherwise the latest version must be ``body.base_number`` (409 with the kind's
        conflict code and ``latest_number`` in the params) and the document must have no issue (422
        with the kind's invalid code and the issues of ``/validate`` in ``params.issues``).

        Args:
            project_id: Identifier of the project.
            body: The document, the version it started from and an optional note.
            database: Workspace database.
            request: Current request (the hooks may read application state from it).
            response: Response, used to answer 200 when nothing was added.

        Returns:
            The new version, or the unchanged latest one.
        """
        view, created = database.write(lambda session: self._save(session, project_id, body, request))
        if not created:
            response.status_code = 200
        return version_response(view)

    def list_versions(
        self,
        project_id: str,
        database: Database,
        sort: VersionSortKey = "number",
        order: SortOrder = "desc",
        limit: Annotated[int, Query(ge=1, le=MAX_LIMIT)] = DEFAULT_LIMIT,
        cursor: str | None = None,
    ) -> Paged[VersionSummary]:
        """List the versions of a project without their documents, newest first by default.

        Args:
            project_id: Identifier of the project.
            database: Workspace database.
            sort: Sort key.
            order: ``asc`` or ``desc``.
            limit: Page size.
            cursor: Cursor from the previous page.

        Returns:
            The page.
        """
        page = database.read(
            lambda session: self._service.list_versions(
                session, project_id, sort=sort, descending=order == "desc", limit=limit, cursor=cursor
            )
        )
        return page_of(page, VersionSummary)

    def get_latest_version(self, project_id: str, database: Database) -> VersionResponse:
        """Read the newest version of a project with its document.

        Args:
            project_id: Identifier of the project.
            database: Workspace database.

        Returns:
            The version with the highest number.
        """
        return version_response(database.read(lambda session: self._service.latest(session, project_id)))

    def get_version(
        self, project_id: str, number: Annotated[int, Path(ge=1, le=MAX_NUMBER)], database: Database
    ) -> VersionResponse:
        """Read one version of a project with its document.

        Args:
            project_id: Identifier of the project.
            number: Version number.
            database: Workspace database.

        Returns:
            The version.
        """
        return version_response(database.read(lambda session: self._service.get(session, project_id, number)))

    def validate_document(
        self, project_id: str, body: ValidateRequest, database: Database, request: Request
    ) -> BaseModel:
        """Validate a document without saving it; archived projects are accepted.

        A document that does not read is reported as an issue, not as an HTTP error.

        Args:
            project_id: Identifier of the project.
            body: The document.
            database: Workspace database.
            request: Current request (the hook may read application state from it).

        Returns:
            Whether the document is valid and every issue found.
        """
        return database.read(lambda session: self._validate(session, project_id, body.document, request))


def versioned_document_router(
    prefix: str, tag: str, routes: VersionedDocumentRoutes, validate_response: type[BaseModel]
) -> APIRouter:
    """Build the five routes of one kind of versioned document.

    Args:
        prefix: Path prefix, e.g. ``/api/v1/projects/{project_id}/pipeline``.
        tag: OpenAPI tag.
        routes: Handlers of the kind.
        validate_response: Response model of ``POST /validate``.

    Returns:
        The router; ``/versions/latest`` is added before ``/versions/{number}`` so it is not read as a
        number.
    """
    router = APIRouter(prefix=prefix, tags=[tag])
    router.add_api_route("/versions", routes.save_version, methods=["POST"], status_code=201)
    router.add_api_route("/versions", routes.list_versions, methods=["GET"])
    router.add_api_route("/versions/latest", routes.get_latest_version, methods=["GET"])
    router.add_api_route("/versions/{number}", routes.get_version, methods=["GET"])
    router.add_api_route(
        "/validate", routes.validate_document, methods=["POST"], response_model=validate_response
    )
    return router
