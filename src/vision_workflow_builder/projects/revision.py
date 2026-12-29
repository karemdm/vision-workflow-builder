"""The monotonic ``store_revision`` of a project: it grows when the stored data a pipeline reads changes."""

from sqlalchemy import update
from sqlalchemy.orm import Session

from vision_workflow_builder.storage.project_cache import mark_project_changed
from vision_workflow_builder.storage.project_tables import Project


def bump_store_revision(session: Session, project_id: str) -> None:
    """Add one to the store revision of a project, inside the caller's write transaction.

    Only an import apply and a real class catalogue change call it (13 section 2.5); the update is atomic in
    SQL, so it never loses a concurrent bump.

    Args:
        session: Write session; the caller commits.
        project_id: Project identifier.
    """
    session.execute(
        update(Project).where(Project.id == project_id).values(store_revision=Project.store_revision + 1)
    )
    mark_project_changed(session, project_id)
