"""Link workspace models to projects: list a project's models, link one, remove it from the project.

Models are workspace-wide (one row and one blob each); ``project_models`` says which a project uses
(docs/design/13-slice1-contracts.md section 2.6). Removing a model from a project deletes the link only
and is refused with ``model_in_use`` while a block picks the model: a Predict block of the project's latest
saved canvas, or a model block of its latest saved item graph (``model_nodes`` in ``models/service.py``),
which a Predict block with a saved graph runs and which projects not yet converted to the canvas still use.
"""

from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from vision_workflow_builder.models.errors import ModelError, ModelErrorCode
from vision_workflow_builder.models.service import ModelView, load_model, model_nodes, to_view
from vision_workflow_builder.projects.service import load_active_project, load_project
from vision_workflow_builder.storage.model_tables import ModelRecord, ProjectModel
from vision_workflow_builder.storage.pipeline_tables import PipelineVersion
from vision_workflow_builder.storage.workflow_tables import WorkflowVersion

PREDICT_BLOCK = "predict"
"""Block type of the canvas block that picks a project model (``params.model_id``)."""


def latest_document(
    session: Session, table: type[PipelineVersion] | type[WorkflowVersion], project_id: str
) -> dict[str, Any] | None:
    """Read the document of the latest saved version of a project's canvas or item graph.

    Args:
        session: Database session.
        table: ``PipelineVersion`` (canvas) or ``WorkflowVersion`` (item graph).
        project_id: Project identifier.

    Returns:
        The document, or ``None`` when nothing is saved.
    """
    return session.scalar(
        select(table.document).where(table.project_id == project_id).order_by(table.number.desc()).limit(1)
    )


def node_type(node: dict[str, Any]) -> str:
    """Give the block type of a document node.

    Args:
        node: A node of a canvas or workflow document.

    Returns:
        The type part of its ``type@version`` block reference.
    """
    return str(node.get("block", "")).partition("@")[0]


def blocks_using(session: Session, project_id: str, model_id: str) -> list[dict[str, str]]:
    """List the blocks of a project that pick a model.

    Args:
        session: Database session.
        project_id: Project identifier.
        model_id: Identifier of the model.

    Returns:
        ``{"block_id", "kind"}`` per block: the Predict blocks of the latest canvas, then the model blocks
        of the latest item graph, each in document order; empty when neither picks the model.
    """
    found: list[dict[str, str]] = []
    canvas = latest_document(session, PipelineVersion, project_id)
    for node in (canvas or {}).get("nodes", []):
        if node_type(node) == PREDICT_BLOCK and (node.get("params") or {}).get("model_id") == model_id:
            found.append({"block_id": str(node["id"]), "kind": PREDICT_BLOCK})
    document = latest_document(session, WorkflowVersion, project_id)
    if document is not None:
        picked = model_nodes(document)
        found.extend(
            {"block_id": str(node["id"]), "kind": node_type(node)}
            for node in document["nodes"]
            if picked.get(str(node["id"])) == model_id
        )
    return found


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
                ``blocks`` in the params) while a block of the latest canvas or item graph picks it.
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
