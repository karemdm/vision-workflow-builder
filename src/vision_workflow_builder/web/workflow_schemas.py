"""Request and response schemas of the workflow version endpoints."""

from datetime import datetime
from typing import Annotated, Any

from pydantic import Field

from vision_workflow_builder.projects.models import MAX_NOTE_LENGTH
from vision_workflow_builder.web.schemas import StrictModel
from vision_workflow_builder.workflow.errors import ValidationIssue

NOTE_CAP = MAX_NOTE_LENGTH * 10


class SaveVersionRequest(StrictModel):
    """Body that saves a workflow version.

    Attributes:
        document: The workflow JSON document (the engine checks and migrates it).
        note: Optional free-text note (the service trims it and enforces its length).
        base_number: Number of the version the draft started from; ``null`` or absent when the
            project has no version yet. A newer latest version answers 409 ``workflow_version_conflict``.
    """

    document: dict[str, Any]
    note: Annotated[str, Field(max_length=NOTE_CAP)] | None = None
    base_number: Annotated[int, Field(ge=1, le=2**31 - 1)] | None = None


class WorkflowVersionSummary(StrictModel):
    """A saved workflow version without its document, as listed.

    Attributes:
        id: Unique identifier.
        project_id: Owning project.
        number: Version number, 1 for the first and increasing per project.
        content_hash: SHA-256 of the canonical document.
        note: Free-text note, if any.
        created_at: Time the version was saved (UTC).
    """

    id: str
    project_id: str
    number: int
    content_hash: str
    note: str | None
    created_at: datetime


class WorkflowVersionResponse(WorkflowVersionSummary):
    """A saved workflow version with its document.

    Attributes:
        document: The canonical workflow document, in the current schema version.
    """

    document: dict[str, Any]


class ValidateRequest(StrictModel):
    """Body that asks to validate a workflow document without saving it.

    Attributes:
        document: The workflow JSON document.
    """

    document: dict[str, Any]


class SampleTestRequest(StrictModel):
    """Body that tests a workflow document, saved or not, on one item.

    Attributes:
        document: The workflow JSON document; it must be valid (422 ``workflow_invalid`` otherwise).
        item_id: The item to run it on.
        base_number: Saved version the draft started from, kept with the activity; ``null`` when none.
    """

    document: dict[str, Any]
    item_id: Annotated[str, Field(min_length=1, max_length=64)]
    base_number: Annotated[int, Field(ge=1, le=2**31 - 1)] | None = None


class IssueResponse(StrictModel):
    """One problem found in a workflow document.

    Attributes:
        code: Engine error code, e.g. ``workflow_cycle`` or ``workflow_required_input_missing``.
        message: Plain English explanation.
        node_id: Node the problem is about, if any.
        edge_id: Edge the problem is about, if any.
        port: Port the problem is about, if any.
        params: Optional ``param`` (parameter path, dotted when nested) and ``rule`` (stable block rule key)
            so the client can translate the message and mark the field; empty when the engine gives none.
    """

    code: str
    message: str
    node_id: str | None = None
    edge_id: str | None = None
    port: str | None = None
    params: dict[str, Any] = Field(default_factory=dict)

    @classmethod
    def from_issue(cls, issue: ValidationIssue) -> "IssueResponse":
        """Convert an engine issue.

        Args:
            issue: The issue.

        Returns:
            The response item.
        """
        return cls(
            code=issue.code.value,
            message=issue.message,
            node_id=issue.node_id,
            edge_id=issue.edge_id,
            port=issue.port,
            params=issue.params,
        )


class ValidateResponse(StrictModel):
    """Result of validating a document.

    Attributes:
        valid: Whether no issue was found.
        issues: Every issue found.
    """

    valid: bool
    issues: list[IssueResponse]


class BlockPortResponse(StrictModel):
    """A port of a block in the catalog.

    Attributes:
        name: Port name, unique on its side of the block.
        kind: Kind of payload (``image``, ``detections``...).
        required: Whether an input must be connected (always true for outputs).
        multiple: Whether an input accepts several edges.
    """

    name: str
    kind: str
    required: bool
    multiple: bool = False


class BlockTypeResponse(StrictModel):
    """A block type of the catalog, with all the editor needs to draw and configure it.

    Attributes:
        ref: Pinned ``type@version``.
        type: Block type name.
        version: Block version.
        category: Catalog category.
        name_key: i18n key of the name.
        help_key: i18n key of the one-line purpose.
        icon: Icon name.
        device: ``cpu``, ``gpu`` or ``any``.
        class_slot: Whether the block owns a class set (a model slot).
        inputs: Input ports, ending with the optional boolean ``when`` gate every block has.
        outputs: Output ports.
        max_per_workflow: Most nodes of this block a workflow may hold, or ``None`` when unlimited.
        params_schema: JSON Schema of the parameters, with defaults, bounds, enums and descriptions.
    """

    ref: str
    type: str
    version: int
    category: str
    name_key: str
    help_key: str
    icon: str
    device: str
    class_slot: bool
    inputs: list[BlockPortResponse]
    outputs: list[BlockPortResponse]
    max_per_workflow: int | None = None
    params_schema: dict[str, Any]


class BlockCatalogResponse(StrictModel):
    """The block catalog.

    Attributes:
        items: Every registered block type ordered by reference.
    """

    items: list[BlockTypeResponse]


class TemplateSetupResponse(StrictModel):
    """One thing still to set up after choosing a template.

    Attributes:
        node: Node id in the template document.
        kind: ``model``, ``class_set``, ``gate_classes`` or ``prompts``.
    """

    node: str
    kind: str


class MissingBlockResponse(StrictModel):
    """A block of a template that this server does not have yet.

    Attributes:
        ref: Block reference (``type@version``).
        name_key: i18n key of the block name.
    """

    ref: str
    name_key: str


class WorkflowTemplateResponse(StrictModel):
    """A workflow template.

    Attributes:
        id: Template id.
        order: Position in the catalog, ascending.
        recommended: Whether the wizard marks it "Recommended".
        name_key: i18n key of the template name.
        summary_key: i18n key of the one-sentence summary.
        example_key: i18n key of the example output.
        document: The workflow document, in the current schema version.
        setup: What is still needed before the workflow can be saved and run.
        available: Whether every block of the template is registered.
        missing_blocks: Blocks that are not registered; empty when ``available``.
    """

    id: str
    order: int
    recommended: bool
    name_key: str
    summary_key: str
    example_key: str
    document: dict[str, Any]
    setup: list[TemplateSetupResponse]
    available: bool
    missing_blocks: list[MissingBlockResponse]


class WorkflowTemplateCatalogResponse(StrictModel):
    """The template catalog (a fixed, bounded list, so not paged).

    Attributes:
        items: Every template ordered by ``order``.
    """

    items: list[WorkflowTemplateResponse]
