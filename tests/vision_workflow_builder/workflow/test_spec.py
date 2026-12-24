"""Tests for vision_workflow_builder.workflow.spec."""

import pytest
from pydantic import ValidationError
from tests.fixtures.workflow.blocks import ClassesParams, ClassFilter, FakeDetect, NoParams, Slice

from vision_workflow_builder.workflow.errors import WorkflowError, WorkflowErrorCode
from vision_workflow_builder.workflow.ports import PortKind
from vision_workflow_builder.workflow.spec import (
    GATE_PORT,
    BlockCategory,
    BlockContext,
    BlockRef,
    BlockSpec,
    PortSpec,
)


def test_block_ref_parse_and_format() -> None:
    """``type@version`` round-trips and references order by type then version."""
    ref = BlockRef.parse("zero_shot_detect@12")
    assert ref == BlockRef("zero_shot_detect", 12)
    assert str(ref) == "zero_shot_detect@12"
    assert sorted([BlockRef("b", 1), BlockRef("a", 2), BlockRef("a", 1)])[0] == BlockRef("a", 1)


@pytest.mark.parametrize("text", ["detect", "detect@", "detect@x", "Detect@1", "detect@0", "detect@-1", "@1"])
def test_block_ref_rejects_malformed_text(text: str) -> None:
    """Missing versions, upper case, zero and negative versions are refused."""
    with pytest.raises(WorkflowError) as caught:
        BlockRef.parse(text)
    assert caught.value.code is WorkflowErrorCode.INVALID_BLOCK_REF


def test_block_ref_rejects_boolean_version() -> None:
    """``True`` is not a version even though it is an int."""
    with pytest.raises(WorkflowError):
        BlockRef("detect", True)


def output(name: str = "out") -> tuple[PortSpec, ...]:
    """Build a single image output.

    Args:
        name: Port name.

    Returns:
        The outputs.
    """
    return (PortSpec(name, PortKind.IMAGE),)


@pytest.mark.parametrize(
    ("inputs", "outputs", "category"),
    [
        ((PortSpec("when", PortKind.BOOLEAN),), output(), BlockCategory.LOGIC),
        ((PortSpec("Bad", PortKind.IMAGE),), output(), BlockCategory.LOGIC),
        ((PortSpec("a", PortKind.IMAGE), PortSpec("a", PortKind.IMAGE)), output(), BlockCategory.LOGIC),
        ((), (), BlockCategory.LOGIC),
        ((PortSpec("a", PortKind.IMAGE),), output(), BlockCategory.INPUT),
        ((PortSpec("a", PortKind.IMAGE, multiple=True),), output(), BlockCategory.LOGIC),
        ((), (PortSpec("o", PortKind.DETECTIONS, multiple=True),), BlockCategory.LOGIC),
    ],
)
def test_block_spec_rejects_bad_ports(
    inputs: tuple[PortSpec, ...], outputs: tuple[PortSpec, ...], category: BlockCategory
) -> None:
    """Reserved, malformed and duplicated port names, no outputs and inputs on input blocks fail."""
    with pytest.raises(WorkflowError) as caught:
        BlockSpec(BlockRef("x", 1), category, NoParams, inputs, outputs)
    assert caught.value.code is WorkflowErrorCode.INVALID_BLOCK_SPEC


@pytest.mark.parametrize("limit", [0, -1])
def test_block_spec_rejects_a_limit_below_one(limit: int) -> None:
    """A block that may appear less than once is a spec error."""
    with pytest.raises(WorkflowError) as caught:
        BlockSpec(BlockRef("x", 1), BlockCategory.INPUT, NoParams, outputs=output(), max_per_workflow=limit)
    assert caught.value.code is WorkflowErrorCode.INVALID_BLOCK_SPEC


def test_block_spec_ports_and_schema() -> None:
    """Ports are found by name, the gate port is implicit and the params schema is JSON Schema."""
    spec = Slice.spec
    assert spec.input_port("image") == PortSpec("image", PortKind.IMAGE)
    gate = spec.input_port(GATE_PORT)
    assert gate is not None and gate.kind is PortKind.BOOLEAN and not gate.required
    assert spec.input_port("nope") is None
    assert spec.output_port("tiles") is not None
    assert spec.output_port("nope") is None
    assert spec.params_schema()["properties"]["tile_size"]["default"] == 640
    assert not spec.is_source


def test_block_type_defaults() -> None:
    """Default rules: no issues, no referenced classes, slot classes or input classes pass through."""
    detect, class_filter = FakeDetect(), ClassFilter()
    context = BlockContext("n", frozenset({"car"}), frozenset({"bus"}))
    params = detect.parse_params({})
    assert detect.validate(params, context) == []
    assert detect.referenced_classes(params) == frozenset()
    assert detect.output_classes(params, context) == frozenset({"car"})
    slice_block = Slice()
    assert slice_block.output_classes(slice_block.parse_params({}), context) == frozenset({"bus"})
    assert class_filter.parse_params({"classes": ["bus"]}) == ClassesParams(classes=("bus",))
    with pytest.raises(ValidationError):
        class_filter.parse_params({"unknown": 1})
