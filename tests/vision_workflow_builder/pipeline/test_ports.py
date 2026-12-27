"""Tests for vision_workflow_builder.pipeline.ports."""

import pytest

from vision_workflow_builder.pipeline.ports import BlockPorts, PipelinePort, PipelinePortKind, kinds_connect

Kind = PipelinePortKind


def test_slice_one_kinds() -> None:
    """Slice 1 has exactly the items, model and predictions kinds."""
    assert {str(kind) for kind in Kind} == {"items", "model", "predictions"}


@pytest.mark.parametrize(
    ("output", "target", "connects"),
    [
        (Kind.ITEMS, Kind.ITEMS, True),
        (Kind.MODEL, Kind.MODEL, True),
        (Kind.MODEL, Kind.ITEMS, False),
        (Kind.PREDICTIONS, Kind.ITEMS, False),
    ],
)
def test_only_equal_kinds_connect(output: Kind, target: Kind, connects: bool) -> None:
    """The canvas has no adapters: a link needs the same kind on both ends."""
    assert kinds_connect(output, target) is connects


@pytest.mark.parametrize(
    ("kind", "many"), [(Kind.ITEMS, True), (Kind.MODEL, False), (Kind.PREDICTIONS, False)]
)
def test_only_items_inputs_take_several_links(kind: Kind, many: bool) -> None:
    """An items input joins several links; every other kind takes one."""
    assert PipelinePort("in", kind).many is many


def test_block_ports_find_ports_by_side() -> None:
    """Inputs and outputs are looked up on their own side only."""
    ports = BlockPorts(
        inputs=(PipelinePort("items", Kind.ITEMS),), outputs=(PipelinePort("predictions", Kind.PREDICTIONS),)
    )
    assert ports.input("items") == PipelinePort("items", Kind.ITEMS)
    assert ports.output("predictions") == PipelinePort("predictions", Kind.PREDICTIONS)
    assert ports.input("predictions") is None and ports.output("items") is None
