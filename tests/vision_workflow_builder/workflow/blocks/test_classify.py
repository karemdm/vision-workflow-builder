"""Tests for vision_workflow_builder.workflow.blocks.classify."""

import pytest
from pydantic import ValidationError

from vision_workflow_builder.workflow.blocks import Classify, builtin_registry
from vision_workflow_builder.workflow.blocks.classify import (
    ClassifyParams,
    classification_frames,
    frame_classification,
)
from vision_workflow_builder.workflow.errors import WorkflowError, WorkflowErrorCode
from vision_workflow_builder.workflow.geometry import TransformChain, crop_step
from vision_workflow_builder.workflow.ports import (
    ClassScore,
    CropsValue,
    ImageRef,
    ImageValue,
    PortKind,
    PortValueBase,
    SubImage,
)
from vision_workflow_builder.workflow.spec import BlockCategory, BlockContext, BlockRef

BLOCK = Classify()
CONTEXT = BlockContext("cls", class_set=frozenset({"car", "truck", "bus"}))
PICTURE = ImageRef(content_hash="i" * 64, width=200, height=100)
WHOLE = ImageValue(image=PICTURE)
CROP = SubImage(
    image=ImageRef(content_hash="c" * 64, width=50, height=40),
    transform=TransformChain((crop_step(10, 20),)),
    source_region_id="r-1",
)


def test_contract_and_registration() -> None:
    """Classify is a model slot with an image, optional crops, and one classifications output."""
    spec = Classify.spec
    assert spec.ref == BlockRef("classify", 1) and spec.category is BlockCategory.MODEL and spec.class_slot
    assert [(port.name, port.kind, port.required) for port in spec.inputs] == [
        ("image", PortKind.IMAGE, True),
        ("crops", PortKind.CROPS, False),
    ]
    assert [(port.name, port.kind) for port in spec.outputs] == [
        ("classifications", PortKind.CLASSIFICATIONS)
    ]
    assert builtin_registry().get(spec.ref).spec is spec


@pytest.mark.parametrize(
    "raw",
    [{"x": 1}, {"top_k": 0}, {"top_k": 101}, {"min_score": 1.5}, {"model_id": "m" * 65}],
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


def test_output_classes_are_the_class_set() -> None:
    """Downstream blocks see the block's own class set."""
    assert BLOCK.output_classes(BLOCK.parse_params({}), CONTEXT) == {"car", "truck", "bus"}


def test_pure_block_refuses_to_run() -> None:
    """Only the worker executor runs a model."""
    with pytest.raises(WorkflowError, match="runs only in a workflow worker") as caught:
        BLOCK.run({}, BLOCK.parse_params({"model_id": "m"}), CONTEXT)
    assert caught.value.code is WorkflowErrorCode.BLOCK_FAILED and caught.value.node_id == "cls"


@pytest.mark.parametrize(
    ("inputs", "expected"),
    [
        ({"image": WHOLE}, [(SubImage(image=PICTURE), None)]),
        ({"image": ImageValue()}, []),
        ({"image": WHOLE, "crops": CropsValue(items=(CROP,))}, [(CROP, "r-1")]),
        ({"image": WHOLE, "crops": CropsValue()}, []),
    ],
)
def test_frames_are_the_image_or_each_crop_with_its_region(
    inputs: dict[str, PortValueBase], expected: list[tuple[SubImage, str | None]]
) -> None:
    """Connected crops replace the whole image, even when there is no crop."""
    assert list(classification_frames(inputs)) == expected


@pytest.mark.parametrize(
    ("scores", "class_ids", "params", "expected"),
    [
        ([0.1, 0.7, 0.2], ("car", "truck", "bus"), {}, [("truck", 0.7)]),
        ([0.1, 0.7, 0.2], ("car", "truck", "bus"), {"top_k": 2}, [("truck", 0.7), ("bus", 0.2)]),
        ([0.1, 0.7, 0.2], ("car", None, "bus"), {"top_k": 3}, [("bus", 0.2), ("car", 0.1)]),
        ([0.1, 0.7, 0.2], ("car", "truck"), {"top_k": 3}, [("truck", 0.7), ("car", 0.1)]),
        ([0.4, 0.4, 0.2], ("car", "truck", "bus"), {"top_k": 2}, [("car", 0.4), ("truck", 0.4)]),
        (
            [0.1, 0.7, 0.2],
            ("car", "truck", "bus"),
            {"top_k": 3, "min_score": 0.15},
            [("truck", 0.7), ("bus", 0.2)],
        ),
        ([0.5, 0.5], ("car", "truck"), {"min_score": 0.9}, []),
    ],
)
def test_frame_classification_maps_ranks_and_filters(
    scores: list[float],
    class_ids: tuple[str | None, ...],
    params: dict[str, object],
    expected: list[tuple[str, float]],
) -> None:
    """Classes map by position (``None`` and past-the-end dropped), best first, ties by index."""
    item = frame_classification(scores, region_id="r-1", class_ids=class_ids, params=ClassifyParams(**params))
    assert item.region_id == "r-1"
    assert [(label.class_id, label.score) for label in item.top_k] == [
        (class_id, pytest.approx(score)) for class_id, score in expected
    ]


def test_scores_are_clipped_into_the_unit_range() -> None:
    """A rounding overshoot never makes an invalid score."""
    item = frame_classification([1.0000001], region_id=None, class_ids=("car",), params=ClassifyParams())
    assert item.top_k == (ClassScore(class_id="car", score=1.0),)
