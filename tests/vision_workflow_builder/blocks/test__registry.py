"""Tests for vision_workflow_builder.blocks._registry."""

import json
from pathlib import Path
from typing import Any, cast

from vision_workflow_builder.blocks._registry import PIPELINE_BLOCKS, block_services
from vision_workflow_builder.blocks.import_data.service import ImportBlockService
from vision_workflow_builder.blocks.predict.service import PredictService
from vision_workflow_builder.pipeline.document import parse_document
from vision_workflow_builder.pipeline.validation import validate_pipeline

GOLDEN = Path(__file__).parents[2] / "fixtures" / "pipeline_document.json"


def test_registry_lists_the_slice_one_blocks_in_palette_order() -> None:
    """Slice 1 registers Import, then Predict."""
    assert [manifest.ref for manifest in PIPELINE_BLOCKS] == ["import_data@1", "predict@1"]


def test_golden_document_is_valid_with_the_registered_blocks() -> None:
    """The document fixture shared with the frontend validates against the real block ports."""
    document = parse_document(json.loads(GOLDEN.read_text(encoding="utf-8")))
    assert validate_pipeline(document, PIPELINE_BLOCKS.port_catalog()) == []


def test_saved_params_of_the_golden_document_are_valid() -> None:
    """Each node's saved parameters are accepted by its block's parameter model."""
    document = parse_document(json.loads(GOLDEN.read_text(encoding="utf-8")))
    for node in document.nodes:
        manifest = PIPELINE_BLOCKS.get(node.block)
        assert manifest is not None
        manifest.params_model.model_validate(node.params)


def test_import_and_predict_are_the_blocks_with_a_service() -> None:
    """The registry builds one service per runnable block type; slice 1 runs Import and Predict."""
    services = block_services(cast(Any, None), cast(Any, None), cast(Any, None), Path("acts"))
    assert list(services) == ["import_data", "predict"]
    assert isinstance(services["import_data"], ImportBlockService)
    assert isinstance(services["predict"], PredictService)
