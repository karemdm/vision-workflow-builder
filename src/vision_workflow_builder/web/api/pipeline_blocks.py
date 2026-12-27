"""Canvas block catalogue endpoint: what the palette, node ports and Parameters panel need."""

from typing import Any

from fastapi import APIRouter

from vision_workflow_builder.blocks._registry import PIPELINE_BLOCKS

router = APIRouter(prefix="/api/v1", tags=["pipeline"])


@router.get("/blocks/pipeline")
def list_pipeline_blocks() -> list[dict[str, Any]]:
    """List the canvas blocks (docs/design/13-slice1-contracts.md §7.1).

    Read-only and not paged: the catalogue is small and the canvas needs all of it at once. Nothing
    is read from the database.

    Returns:
        One ``{type, version, category, ports, params_schema, i18n, human, summary_fields,
        suggested_next}`` entry per block, in palette order.
    """
    return PIPELINE_BLOCKS.to_json()
