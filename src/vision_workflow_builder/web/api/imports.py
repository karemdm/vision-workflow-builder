"""Import endpoints: preview what a folder or video would give, and start the import activity.

Handlers are plain functions so FastAPI runs them in worker threads: they read the database and the
source folder. Domain errors become the ``{code, detail, params}`` envelope through the app's handlers.
The server is local and single-user, so any path may be imported; ``get_import_roots`` is the one place
to restrict it (a setting would be read there, and tests override it).
"""

from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, Depends

from vision_workflow_builder.activities.runner import ActivityRunner
from vision_workflow_builder.projects.service import load_active_project
from vision_workflow_builder.tasks.import_preview import preview_import
from vision_workflow_builder.tasks.importing import submit_import
from vision_workflow_builder.web.api.activities import ActivityResponse, to_response
from vision_workflow_builder.web.database import WorkspaceDatabase
from vision_workflow_builder.web.dependencies import get_activity_runner, get_database
from vision_workflow_builder.web.import_schemas import ImportPreviewResponse, ImportRequest

router = APIRouter(prefix="/api/v1/projects", tags=["imports"])
Database = Annotated[WorkspaceDatabase, Depends(get_database)]
Runner = Annotated[ActivityRunner, Depends(get_activity_runner)]


def get_import_roots() -> tuple[Path, ...]:
    """Return the folders an import source must be inside.

    Returns:
        Empty: any folder or video is allowed (the design defines no import roots).
    """
    return ()


ImportRoots = Annotated[tuple[Path, ...], Depends(get_import_roots)]


def ensure_active_project(database: WorkspaceDatabase, project_id: str) -> None:
    """Check that a project exists and is not archived.

    Args:
        database: Workspace database.
        project_id: Identifier of the project.

    Raises:
        ProjectError: With ``project_not_found`` or ``project_archived``.
    """
    database.read(lambda session: load_active_project(session, project_id).id)


@router.post("/{project_id}/imports/preview")
def preview_project_import(
    project_id: str, body: ImportRequest, database: Database, roots: ImportRoots
) -> ImportPreviewResponse:
    """Describe what an import would do, without decoding or copying anything.

    Args:
        project_id: Identifier of the project.
        body: What to import.
        database: Workspace database.
        roots: Folders the source must be inside (empty: any).

    Returns:
        Counts, video properties and estimates.
    """
    ensure_active_project(database, project_id)
    return ImportPreviewResponse.from_preview(preview_import(body.to_spec(), roots))


@router.post("/{project_id}/imports", status_code=202)
def start_project_import(
    project_id: str, body: ImportRequest, database: Database, runner: Runner, roots: ImportRoots
) -> ActivityResponse:
    """Queue the ``data.import`` activity; the task appears when it is done.

    Args:
        project_id: Identifier of the project.
        body: What to import.
        database: Workspace database.
        runner: Activity runner.
        roots: Folders the source must be inside (empty: any).

    Returns:
        The waiting activity.
    """
    ensure_active_project(database, project_id)
    return to_response(submit_import(runner, project_id, body.to_spec(), roots))
