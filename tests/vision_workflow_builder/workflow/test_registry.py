"""Tests for vision_workflow_builder.workflow.registry."""

import pytest
from tests.fixtures.workflow.blocks import NoParams, Slice

from vision_workflow_builder.workflow.errors import WorkflowError, WorkflowErrorCode
from vision_workflow_builder.workflow.ports import PortKind, PortValueBase
from vision_workflow_builder.workflow.registry import BlockRegistry
from vision_workflow_builder.workflow.spec import (
    BlockCategory,
    BlockContext,
    BlockRef,
    BlockSpec,
    BlockType,
    PortSpec,
)


class SliceV2(BlockType[NoParams]):
    """A second version of the slice block."""

    spec = BlockSpec(
        BlockRef("slice", 2),
        BlockCategory.PREPROCESS,
        NoParams,
        inputs=(PortSpec("image", PortKind.IMAGE),),
        outputs=(PortSpec("tiles", PortKind.TILES),),
    )

    def run(
        self, inputs: dict[str, PortValueBase], params: NoParams, context: BlockContext
    ) -> dict[str, PortValueBase]:
        """Not used."""
        raise AssertionError


def test_versions_live_side_by_side() -> None:
    """Two versions of a type are both registered; the latest is the highest."""
    registry = BlockRegistry([SliceV2(), Slice()])
    assert registry.versions("slice") == (1, 2)
    assert registry.latest("slice") == BlockRef("slice", 2)
    assert isinstance(registry.get(BlockRef("slice", 1)), Slice)
    assert registry.find(BlockRef("slice", 3)) is None
    assert BlockRef("slice", 2) in registry
    assert len(registry) == 2
    assert [block.spec.ref.version for block in registry] == [1, 2]
    assert registry.versions("nope") == ()


def test_duplicate_and_unknown_blocks_are_coded_errors() -> None:
    """Registering twice and asking for unknown blocks fail with codes."""
    registry = BlockRegistry([Slice()])
    with pytest.raises(WorkflowError) as duplicate:
        registry.register(Slice())
    assert duplicate.value.code is WorkflowErrorCode.DUPLICATE_BLOCK
    with pytest.raises(WorkflowError) as unknown:
        registry.get(BlockRef("detect", 1))
    assert unknown.value.code is WorkflowErrorCode.UNKNOWN_BLOCK
    with pytest.raises(WorkflowError) as no_type:
        registry.latest("detect")
    assert no_type.value.code is WorkflowErrorCode.UNKNOWN_BLOCK
