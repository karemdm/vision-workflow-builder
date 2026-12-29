"""Helpers of the per-project cache (``project_states``) that any layer may call inside a write.

Changes made with Core statements (``update(...)``, bulk ``insert(...)``) are invisible to the ORM session
events that keep the cache (``orchestration.project_states``); the code that issues them marks the project
here, and the cache recomputes it when the transaction commits.
"""

from sqlalchemy.orm import Session

from vision_workflow_builder.storage.project_tables import ProjectState

MARKED_PROJECTS_KEY = "vwb_marked_projects"
"""Key of ``Session.info`` that holds the projects to recompute when the transaction commits."""


def mark_project_changed(session: Session, project_id: str) -> None:
    """Ask the cache to recompute a project's pipeline word when the open transaction commits.

    Args:
        session: Write session.
        project_id: Project whose stored data changed through a Core statement.
    """
    marked: set[str] = session.info.setdefault(MARKED_PROJECTS_KEY, set())
    marked.add(project_id)


def take_marked_projects(session: Session) -> set[str]:
    """Remove and return the projects marked in this transaction.

    Args:
        session: Write session.

    Returns:
        The marked project ids (empty when none).
    """
    marked: set[str] = session.info.pop(MARKED_PROJECTS_KEY, set())
    return marked


def project_state_row(session: Session, project_id: str) -> ProjectState:
    """Load the cache row of a project, adding an unknown one when it has none yet.

    Args:
        session: Write session.
        project_id: Project identifier (it must exist).

    Returns:
        The row, attached to the session.
    """
    row = session.get(ProjectState, project_id)
    if row is None:
        row = ProjectState(project_id=project_id, pipeline_word=None, running_blocks=0, trash_bytes=None)
        session.add(row)
    return row
