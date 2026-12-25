"""Tests for vision_workflow_builder.workflow.block_metadata."""

import json
from pathlib import Path

import pytest
from pydantic import BaseModel

from vision_workflow_builder.workflow.block_metadata import BlockDevice, metadata_for
from vision_workflow_builder.workflow.blocks import builtin_registry
from vision_workflow_builder.workflow.ports import PortKind
from vision_workflow_builder.workflow.spec import BlockCategory, BlockRef, BlockSpec, PortSpec


class EmptyParams(BaseModel):
    """Parameters of the stand-in block."""


def spec_of(block_type: str, category: BlockCategory) -> BlockSpec[EmptyParams]:
    """Build a minimal spec.

    Args:
        block_type: Block type name.
        category: Category.

    Returns:
        The spec.
    """
    return BlockSpec(
        BlockRef(block_type, 1), category, EmptyParams, outputs=(PortSpec("out", PortKind.IMAGE),)
    )


@pytest.mark.parametrize(
    ("block_type", "icon"),
    [
        ("input", "image"),
        ("class_filter", "filter"),
        ("score_size_filter", "sliders-horizontal"),
        ("nms", "layers"),
        ("crop", "crop"),
        ("attach_labels", "tags"),
        ("slice", "grid-3x3"),
        ("stitch", "combine"),
        ("condition", "split"),
        ("output", "file-output"),
        ("detect", "scan-search"),
    ],
)
def test_builtin_overrides(block_type: str, icon: str) -> None:
    """Built-in blocks use their own icon and the type-based i18n keys."""
    block = next(b for b in builtin_registry() if b.spec.ref.type == block_type)
    meta = metadata_for(block.spec)
    assert meta.icon == icon
    assert meta.device is BlockDevice.CPU
    assert meta.name_key == f"workflowEditor.blocks.{block_type}.name"
    assert meta.help_key == f"workflowEditor.blocks.{block_type}.help"


def test_defaults_come_from_the_category() -> None:
    """Without an override the icon follows the category and model blocks run on any device."""
    model = metadata_for(spec_of("segment", BlockCategory.MODEL))
    assert (model.icon, model.device) == ("scan-search", BlockDevice.ANY)
    assert metadata_for(spec_of("source", BlockCategory.INPUT)).icon == "image"


FRONTEND_FIXTURE = Path(__file__).parents[3] / "frontend" / "tests" / "fixtures" / "builtin-blocks.json"
"""The built-in blocks' i18n keys, which a frontend rule test checks against both locale files."""


def test_frontend_fixture_lists_every_builtin_block() -> None:
    """The frontend fixture holds the ref and i18n keys of every built-in block, sorted by ref.

    When a built-in block is added, regenerate the fixture and add its name and help in en and pt.
    """
    expected = sorted(
        (
            {
                "ref": str(block.spec.ref),
                "name_key": metadata_for(block.spec).name_key,
                "help_key": metadata_for(block.spec).help_key,
            }
            for block in builtin_registry()
        ),
        key=lambda row: row["ref"],
    )
    assert json.loads(FRONTEND_FIXTURE.read_text(encoding="utf-8")) == expected
