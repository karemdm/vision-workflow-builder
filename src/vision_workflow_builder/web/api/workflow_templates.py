"""Workflow template catalog endpoint: the starting points of the wizard and the editor's empty state."""

from functools import cache
from typing import Annotated

from fastapi import APIRouter, Depends

from vision_workflow_builder.web.dependencies import get_block_registry
from vision_workflow_builder.web.workflow_schemas import (
    MissingBlockResponse,
    TemplateSetupResponse,
    WorkflowTemplateCatalogResponse,
    WorkflowTemplateResponse,
)
from vision_workflow_builder.workflow.block_metadata import KEY_PREFIX
from vision_workflow_builder.workflow.registry import BlockRegistry
from vision_workflow_builder.workflow.templates import TemplateCatalog, TemplateEntry

router = APIRouter(prefix="/api/v1", tags=["workflow"])
Blocks = Annotated[BlockRegistry, Depends(get_block_registry)]
TEMPLATE_KEY_PREFIX = "wizard.templates"
"""Prefix of the i18n keys of template texts in the frontend locale files."""


@cache
def template_catalog() -> TemplateCatalog:
    """Load the templates once (they only change with a release).

    Returns:
        The catalog.
    """
    return TemplateCatalog()


def template_response(entry: TemplateEntry) -> WorkflowTemplateResponse:
    """Describe one template.

    Args:
        entry: The template with its availability.

    Returns:
        The response item.
    """
    template = entry.template
    key = f"{TEMPLATE_KEY_PREFIX}.{template.id}"
    return WorkflowTemplateResponse(
        id=template.id,
        order=template.order,
        recommended=template.recommended,
        name_key=f"{key}.name",
        summary_key=f"{key}.summary",
        example_key=f"{key}.example",
        document=template.document,
        setup=[TemplateSetupResponse(node=slot.node, kind=slot.kind) for slot in template.setup],
        available=entry.available,
        missing_blocks=[
            MissingBlockResponse(ref=str(ref), name_key=f"{KEY_PREFIX}.{ref.type}.name")
            for ref in entry.missing_blocks
        ],
    )


@router.get("/workflow-templates")
def list_workflow_templates(registry: Blocks) -> WorkflowTemplateCatalogResponse:
    """List the workflow templates and whether this server can use each one.

    Read-only, not paged (a small fixed list) and independent of any project.

    Args:
        registry: Registry of block types.

    Returns:
        Every template ordered by ``order``.
    """
    entries = template_catalog().entries(registry)
    return WorkflowTemplateCatalogResponse(items=[template_response(entry) for entry in entries])
