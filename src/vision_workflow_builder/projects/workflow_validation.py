"""Check a workflow document against a project without saving anything.

Parsing and every rule come from the workflow engine: the project only supplies its class catalog
(active classes) and the caller supplies the block registry. The pure ``workflow`` package may not
read the model registry, so this layer (which may use the database) loads the models the document's
model blocks (Detect, Classify, Semantic segmentation) name and hands their tasks and class counts to
validation; saving a version validates through the same service, so both report the same model issues.
"""

from sqlalchemy import select
from sqlalchemy.orm import Session

from vision_workflow_builder.projects.catalog import ClassCatalog as ProjectCatalog
from vision_workflow_builder.projects.service import load_project
from vision_workflow_builder.storage.model_tables import ModelRecord
from vision_workflow_builder.workflow.classes import ClassCatalog, ProjectClass
from vision_workflow_builder.workflow.errors import ValidationIssue, WorkflowError, WorkflowErrorCode
from vision_workflow_builder.workflow.graph import Workflow
from vision_workflow_builder.workflow.hashing import canonical_json
from vision_workflow_builder.workflow.model_checks import SlotModel, model_ids
from vision_workflow_builder.workflow.registry import BlockRegistry
from vision_workflow_builder.workflow.serialization import load_workflow
from vision_workflow_builder.workflow.validation import validate_workflow


class WorkflowValidationService:
    """Validates documents on behalf of a project; read-only, so it works on archived projects."""

    def __init__(self) -> None:
        """Create the service."""
        self._classes = ProjectCatalog()

    def validate(
        self, session: Session, project_id: str, document: object, registry: BlockRegistry
    ) -> list[ValidationIssue]:
        """List every problem of a document, or nothing when it is valid.

        Args:
            session: Read session.
            project_id: Project identifier.
            document: Decoded workflow JSON document (older schema versions are migrated).
            registry: Block types and versions the workflow may use.

        Returns:
            The issues; a document that does not parse gives one ``INVALID_DOCUMENT`` issue.

        Raises:
            ProjectError: With ``PROJECT_NOT_FOUND``.
        """
        load_project(session, project_id)
        try:
            workflow = load_workflow(canonical_json(document))
        except WorkflowError as error:
            return [ValidationIssue(error.code, error.message)]
        except (ValueError, TypeError) as error:
            return [
                ValidationIssue(WorkflowErrorCode.INVALID_DOCUMENT, f"not a valid workflow document: {error}")
            ]
        views = self._classes.list_classes(session, project_id)
        catalog = ClassCatalog(ProjectClass(id=view.id, name=view.name) for view in views)
        return validate_workflow(workflow, registry, catalog, self._slot_models(session, workflow))

    @staticmethod
    def _slot_models(session: Session, workflow: Workflow) -> dict[str, SlotModel]:
        """Read the task and classes of the imported models the model blocks name.

        Args:
            session: Read session.
            workflow: The parsed workflow.

        Returns:
            Task, class count and class names by model id; ids that name no model are absent.
        """
        ids = model_ids(workflow)
        if not ids:
            return {}
        rows = session.execute(
            select(ModelRecord.id, ModelRecord.task, ModelRecord.class_names).where(ModelRecord.id.in_(ids))
        )
        return {model_id: SlotModel(task, len(names), tuple(names)) for model_id, task, names in rows}
