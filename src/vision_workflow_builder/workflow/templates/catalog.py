"""Template catalog: one JSON file per template, loaded from this package, checked against a registry.

A template file is ``{id, order, recommended, document, setup}``: ``document`` is a workflow document in
the current schema version and ``setup`` lists what a person still has to give before the workflow can
run (for example the model of a Detect node). A template whose blocks are not all registered is
*unavailable*; the refs that are missing are reported so the UI can say why.
"""

import json
from dataclasses import dataclass
from importlib import resources
from typing import Any, Literal

from pydantic import Field

from vision_workflow_builder.workflow.errors import WorkflowError, WorkflowErrorCode
from vision_workflow_builder.workflow.graph import Workflow
from vision_workflow_builder.workflow.ports import FrozenModel
from vision_workflow_builder.workflow.registry import BlockRegistry
from vision_workflow_builder.workflow.serialization import workflow_from_document
from vision_workflow_builder.workflow.spec import BlockRef

SetupKind = Literal["model", "class_set", "gate_classes", "prompts"]
"""What a person still has to give to a node of a template."""

TEMPLATE_SUFFIX = ".json"


class SetupSlot(FrozenModel):
    """One thing to set up after choosing a template.

    Attributes:
        node: Id of the node in the template document.
        kind: What is missing there.
    """

    node: str = Field(min_length=1)
    kind: SetupKind


class WorkflowTemplate(FrozenModel):
    """A template as stored in its JSON file.

    Attributes:
        id: Unique template id (also its file name).
        order: Position in the catalog, ascending.
        recommended: Whether the wizard marks it "Recommended".
        document: The workflow document, in the current schema version.
        setup: What is still needed before the workflow can be saved and run.
    """

    id: str = Field(min_length=1)
    order: int
    recommended: bool = False
    document: dict[str, Any]
    setup: tuple[SetupSlot, ...] = ()

    def workflow(self) -> Workflow:
        """Parse the document.

        Returns:
            The workflow.

        Raises:
            WorkflowError: ``INVALID_DOCUMENT`` if the document is malformed.
        """
        return workflow_from_document(self.document)

    def block_refs(self) -> tuple[BlockRef, ...]:
        """List the distinct blocks the document uses.

        Returns:
            References sorted by ``type@version``.
        """
        return tuple(sorted({node.block for node in self.workflow().nodes}))


@dataclass(frozen=True)
class TemplateEntry:
    """A template with its availability.

    Attributes:
        template: The template.
        missing_blocks: Block refs of the template that the registry does not have; empty when usable.
    """

    template: WorkflowTemplate
    missing_blocks: tuple[BlockRef, ...]

    @property
    def available(self) -> bool:
        """Tell whether every block of the template is registered.

        Returns:
            ``True`` when no block is missing.
        """
        return not self.missing_blocks


def load_templates() -> tuple[WorkflowTemplate, ...]:
    """Read every template file of this package.

    Returns:
        The templates ordered by ``order`` then id.

    Raises:
        WorkflowError: ``INVALID_DOCUMENT`` if a file is malformed or its id differs from its file name,
            or if two templates share an id or an order.
    """
    found: list[WorkflowTemplate] = []
    for entry in resources.files(__package__).iterdir():
        if not entry.name.endswith(TEMPLATE_SUFFIX):
            continue
        try:
            template = WorkflowTemplate.model_validate(json.loads(entry.read_text(encoding="utf-8")))
            template.workflow()
        except ValueError as error:
            raise WorkflowError(
                WorkflowErrorCode.INVALID_DOCUMENT, f"template file {entry.name} is invalid: {error}"
            ) from error
        if entry.name != f"{template.id}{TEMPLATE_SUFFIX}":
            raise WorkflowError(
                WorkflowErrorCode.INVALID_DOCUMENT, f"template file {entry.name} holds id {template.id!r}"
            )
        found.append(template)
    ids = [template.id for template in found]
    orders = [template.order for template in found]
    if len(set(ids)) != len(ids) or len(set(orders)) != len(orders):
        raise WorkflowError(WorkflowErrorCode.INVALID_DOCUMENT, "template ids and orders must be unique")
    return tuple(sorted(found, key=lambda template: (template.order, template.id)))


class TemplateCatalog:
    """The templates shipped with the library."""

    def __init__(self, templates: tuple[WorkflowTemplate, ...] | None = None) -> None:
        """Create the catalog.

        Args:
            templates: The templates; read from the package files when omitted.
        """
        self._templates = load_templates() if templates is None else templates

    def entries(self, registry: BlockRegistry) -> tuple[TemplateEntry, ...]:
        """List the templates with their availability.

        Args:
            registry: Block types known to the running server.

        Returns:
            One entry per template, in catalog order.
        """
        return tuple(
            TemplateEntry(template, tuple(ref for ref in template.block_refs() if ref not in registry))
            for template in self._templates
        )
