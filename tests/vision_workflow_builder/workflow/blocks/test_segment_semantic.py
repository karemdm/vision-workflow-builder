"""Tests for vision_workflow_builder.workflow.blocks.segment_semantic."""

import pytest
from pydantic import ValidationError

from vision_workflow_builder.workflow.blocks import SegmentSemantic, builtin_registry
from vision_workflow_builder.workflow.blocks.segment_semantic import (
    FoundClass,
    SegmentSemanticParams,
    class_of,
    semantic_value,
)
from vision_workflow_builder.workflow.errors import WorkflowError, WorkflowErrorCode
from vision_workflow_builder.workflow.ports import PortKind, RleMask
from vision_workflow_builder.workflow.spec import BlockCategory, BlockContext, BlockRef

BLOCK = SegmentSemantic()
CONTEXT = BlockContext("seg", class_set=frozenset({"road", "car"}))
LEFT = RleMask.from_rows([[True, False], [True, False]])
"""Two pixels."""
CORNER = RleMask.from_rows([[False, True], [False, False]])
"""One pixel."""


def test_contract_and_registration() -> None:
    """The block is a model slot with an image, optional crops, and one semantic mask output."""
    spec = SegmentSemantic.spec
    assert spec.ref == BlockRef("segment_semantic", 1) and spec.category is BlockCategory.MODEL
    assert spec.class_slot
    assert [(port.name, port.kind, port.required) for port in spec.inputs] == [
        ("image", PortKind.IMAGE, True),
        ("crops", PortKind.CROPS, False),
    ]
    assert [(port.name, port.kind) for port in spec.outputs] == [("semantic_mask", PortKind.SEMANTIC_MASK)]
    assert builtin_registry().get(spec.ref).spec is spec


@pytest.mark.parametrize(
    "raw",
    [{"x": 1}, {"min_score": -0.1}, {"min_score": 1.5}, {"min_area": -1}, {"model_id": "m" * 65}],
)
def test_params_refuse_out_of_range_values(raw: dict[str, object]) -> None:
    """Unknown fields and values outside their range are refused."""
    with pytest.raises(ValidationError):
        BLOCK.parse_params(raw)


@pytest.mark.parametrize(("raw", "rules"), [({"model_id": "m"}, []), ({}, ["model_required"])])
def test_validation_needs_a_model(raw: dict[str, object], rules: list[str]) -> None:
    """A missing model is the ``model_required`` block rule on ``model_id``."""
    issues = BLOCK.validate(BLOCK.parse_params(raw), CONTEXT)
    assert [(issue.code, issue.param, issue.rule) for issue in issues] == [
        (WorkflowErrorCode.BLOCK_RULE, "model_id", rule) for rule in rules
    ]


def test_output_classes_are_the_class_set_and_the_pure_block_refuses_to_run() -> None:
    """Downstream blocks see the block's own class set; only the worker executor runs a model."""
    assert BLOCK.output_classes(BLOCK.parse_params({}), CONTEXT) == {"road", "car"}
    with pytest.raises(WorkflowError, match="runs only in a workflow worker") as caught:
        BLOCK.run({}, BLOCK.parse_params({"model_id": "m"}), CONTEXT)
    assert caught.value.code is WorkflowErrorCode.BLOCK_FAILED and caught.value.node_id == "seg"


@pytest.mark.parametrize(("index", "expected"), [(0, None), (1, "road"), (2, "car"), (3, None), (-1, None)])
def test_class_of_maps_by_position(index: int, expected: str | None) -> None:
    """Model class ``i`` is ``class_set[i]``; "Not used" and classes past the end are dropped."""
    assert class_of((None, "road", "car"), index) == expected


@pytest.mark.parametrize(
    ("class_ids", "params", "expected"),
    [
        ((None, "road", "car"), {}, [("road", LEFT, 0.8), ("car", CORNER, 0.6)]),
        (("bg", "road"), {}, [("road", LEFT, 0.8)]),
        ((None, "road", "car"), {"min_area": 2}, [("road", LEFT, 0.8)]),
        ((None, None, None), {}, []),
    ],
)
def test_semantic_value_maps_classes_and_drops_small_ones(
    class_ids: tuple[str | None, ...],
    params: dict[str, object],
    expected: list[tuple[str, RleMask, float]],
) -> None:
    """Classes keep model order, unused ones and those under ``min_area`` pixels are left out."""
    found = [FoundClass(2, CORNER, 0.6), FoundClass(1, LEFT, 0.8)]
    value = semantic_value(found, class_ids, SegmentSemanticParams(**params))
    assert [(entry.class_id, entry.mask, entry.score) for entry in value.masks] == expected


def test_empty_masks_and_rounding_overshoots_are_handled() -> None:
    """A class without pixels gives no mask; a score just above 1 is clipped."""
    empty = RleMask(width=2, height=2, counts=(4,))
    value = semantic_value(
        [FoundClass(0, empty, 0.5), FoundClass(1, CORNER, 1.0000001)],
        ("sky", "road"),
        SegmentSemanticParams(),
    )
    assert [(entry.class_id, entry.score) for entry in value.masks] == [("road", 1.0)]
