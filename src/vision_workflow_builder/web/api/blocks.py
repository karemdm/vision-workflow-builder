"""Block catalog endpoint: what the editor palette, node ports and params form need."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends

from vision_workflow_builder.web.dependencies import get_block_registry
from vision_workflow_builder.web.workflow_schemas import (
    BlockCatalogResponse,
    BlockPortResponse,
    BlockTypeResponse,
)
from vision_workflow_builder.workflow.block_metadata import metadata_for
from vision_workflow_builder.workflow.ports import PortKind
from vision_workflow_builder.workflow.registry import BlockRegistry
from vision_workflow_builder.workflow.spec import GATE_PORT, BlockType, PortSpec

router = APIRouter(prefix="/api/v1", tags=["workflow"])
Blocks = Annotated[BlockRegistry, Depends(get_block_registry)]


def port_response(port: PortSpec, required: bool) -> BlockPortResponse:
    """Convert a port spec.

    Args:
        port: The port.
        required: Whether the port must be connected.

    Returns:
        The response item.
    """
    return BlockPortResponse(name=port.name, kind=port.kind.value, required=required, multiple=port.multiple)


def block_response(block: BlockType[Any]) -> BlockTypeResponse:
    """Describe one block type for the editor.

    Args:
        block: The block type.

    Returns:
        Its ports (plus the implicit ``when`` gate), parameters schema and editor metadata.
    """
    spec = block.spec
    meta = metadata_for(spec)
    gate = PortSpec(GATE_PORT, PortKind.BOOLEAN, required=False)
    inputs = [port_response(port, port.required) for port in (*spec.inputs, gate)]
    return BlockTypeResponse(
        ref=str(spec.ref),
        type=spec.ref.type,
        version=spec.ref.version,
        category=spec.category.value,
        name_key=meta.name_key,
        help_key=meta.help_key,
        icon=meta.icon,
        device=meta.device.value,
        class_slot=spec.class_slot,
        inputs=inputs,
        outputs=[port_response(port, True) for port in spec.outputs],
        max_per_workflow=spec.max_per_workflow,
        params_schema=spec.params_schema(),
    )


@router.get("/blocks")
def list_blocks(registry: Blocks) -> BlockCatalogResponse:
    """List the block catalog.

    Read-only and not paged: the catalog is small (a few dozen entries) and the editor needs all of
    it at once. Nothing is read from the database.

    Args:
        registry: Registry of block types.

    Returns:
        Every registered block type ordered by reference.
    """
    return BlockCatalogResponse(items=[block_response(block) for block in registry])
