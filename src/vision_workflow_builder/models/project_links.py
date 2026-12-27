"""Link workspace models to projects: list a project's models, link one, remove it from the project.

Models are workspace-wide (one row and one blob each); ``project_models`` says which a project uses
(docs/design/13-slice1-contracts.md section 2.6). Removing a model from a project deletes the link only
and is refused with ``model_in_use`` while a model block of the project's latest saved workflow picks the
model. Until the pipeline canvas exists the latest saved workflow is the only place a block picks a
model, so the check reads its model nodes (``model_nodes`` in ``models/service.py``); the canvas's
Predict block joins it when it lands.
"""

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from vision_workflow_builder.models.errors import ModelError, ModelErrorCode
from vision_workflow_builder.models.service import ModelView, load_model, model_nodes, to_view
from vision_workflow_builder.projects.service import load_active_project, load_project
from vision_workflow_builder.storage.model_tables import ModelRecord, ProjectModel
from vision_workflow_builder.storage.workflow_tables import WorkflowVersion


def blocks_using(session: Session, project_id: str, model_id: str) -> list[dict[str, str]]:
    """List the model blocks of the latest saved workflow of a project that pick a model.

    Args:
        session: Database session.
        project_id: Project identifier.
        model_id: Identifier of the model.

    Returns:
        ``{"block_id", "kind"}`` per block, in document order; empty when the project has no workflow.
    """
    document = session.scalar(
        select(WorkflowVersion.document)
        .where(WorkflowVersion.project_id == project_id)
        .order_by(WorkflowVersion.number.desc())
        .limit(1)
    )
    if document is None:
        return []
    picked = model_nodes(document)
    kinds = {str(node["id"]): str(node.get("block", "")).partition("@")[0] for node in document["nodes"]}
    return [
        {"block_id": node_id, "kind": kinds[node_id]} for node_id in kinds if picked.get(node_id) == model_id
    ]


def link_model(session: Session, project_id: str, model_id: str) -> bool:
    """Link a model to a project without checking either (the caller already loaded both).

    Args:
        session: Write session; the caller commits.
        project_id: Project identifier.
        model_id: Identifier of the model.

    Returns:
        ``True`` when the link was created, ``False`` when it already existed.
    """
    if session.get(ProjectModel, (project_id, model_id)) is not None:
        return False
    session.add(ProjectModel(project_id=project_id, model_id=model_id))
    session.flush()
    return True


def link_imported(project_id: str, session: Session, view: ModelView) -> None:
    """Link a model that was just imported to the project it was imported from.

    Built to be bound with ``functools.partial(link_imported, project_id)`` as the ``on_created`` hook of
    ``import_model``.

    Args:
        project_id: Project identifier.
        session: Write session of the import.
        view: The new model.

    Raises:
        ProjectError: ``project_not_found`` or ``project_archived``, which undoes the import's row.
    """
    load_active_project(session, project_id)
    link_model(session, project_id, view.id)


class ProjectModelService:
    """Operations on the models a project uses; every method takes the session of the caller."""

    def list_models(self, session: Session, project_id: str) -> list[ModelView]:
        """List the models linked to a project, oldest link first.

        Args:
            session: Read session.
            project_id: Project identifier.

        Returns:
            The linked models.

        Raises:
            ProjectError: ``project_not_found`` when the project does not exist.
        """
        load_project(session, project_id)
        rows = session.scalars(
            select(ModelRecord)
            .join(ProjectModel, ProjectModel.model_id == ModelRecord.id)
            .where(ProjectModel.project_id == project_id)
            .order_by(ProjectModel.added_at, ModelRecord.id)
        )
        return [to_view(row) for row in rows]

    def link(self, session: Session, project_id: str, model_id: str) -> tuple[ModelView, bool]:
        """Link a workspace model to an active project; linking twice changes nothing.

        Args:
            session: Write session.
            project_id: Project identifier.
            model_id: Identifier of the model.

        Returns:
            The model and whether the link is new.

        Raises:
            ProjectError: ``project_not_found`` or ``project_archived``.
            ModelError: ``model_not_found`` when the model does not exist.
        """
        load_active_project(session, project_id)
        row = load_model(session, model_id)
        return to_view(row), link_model(session, project_id, model_id)

    def unlink(self, session: Session, project_id: str, model_id: str) -> None:
        """Remove a model from a project: the link goes, the model row and its file stay.

        Removing a model that is not linked changes nothing.

        Args:
            session: Write session.
            project_id: Project identifier.
            model_id: Identifier of the model.

        Raises:
            ProjectError: ``project_not_found`` or ``project_archived``.
            ModelError: ``model_not_found`` when the model does not exist, or ``model_in_use`` (with
                ``blocks`` in the params) while a block of the latest workflow picks it.
        """
        load_active_project(session, project_id)
        load_model(session, model_id)
        blocks = blocks_using(session, project_id, model_id)
        if blocks:
            raise ModelError(
                ModelErrorCode.MODEL_IN_USE,
                "a block of the project still uses this model",
                {"model_id": model_id, "blocks": blocks},
            )
        session.execute(
            delete(ProjectModel).where(
                ProjectModel.project_id == project_id, ProjectModel.model_id == model_id
            )
        )
