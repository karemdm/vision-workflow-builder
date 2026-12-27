"""Tests for vision_workflow_builder.workflow.blocks.zero_shot_detect."""

import pytest
from pydantic import ValidationError

from vision_workflow_builder.workflow.blocks import ZeroShotDetect, builtin_registry
from vision_workflow_builder.workflow.blocks.detect import DetectParams
from vision_workflow_builder.workflow.blocks.zero_shot_detect import ZeroShotDetectParams, detect_params
from vision_workflow_builder.workflow.errors import WorkflowError, WorkflowErrorCode
from vision_workflow_builder.workflow.ports import PortKind
from vision_workflow_builder.workflow.spec import BlockCategory, BlockContext, BlockRef

BLOCK = ZeroShotDetect()
CONTEXT = BlockContext("zs", class_set=frozenset({"cat", "dog"}))


def test_contract_and_registration() -> None:
    """A model slot with Detect's inputs and one detections output."""
    spec = ZeroShotDetect.spec
    assert spec.ref == BlockRef("zero_shot_detect", 1) and spec.category is BlockCategory.MODEL
    assert spec.class_slot
    assert [(port.name, port.kind, port.required) for port in spec.inputs] == [
        ("image", PortKind.IMAGE, True),
        ("tiles", PortKind.TILES, False),
        ("crops", PortKind.CROPS, False),
    ]
    assert [(port.name, port.kind) for port in spec.outputs] == [("detections", PortKind.DETECTIONS)]
    assert builtin_registry().get(spec.ref).spec is spec


@pytest.mark.parametrize(
    "raw",
    [
        {"x": 1},
        {"prompts": [""]},
        {"prompts": ["c" * 201]},
        {"prompts": [f"p{n}" for n in range(101)]},
        {"min_score": -0.1},
        {"iou_threshold": 1.1},
        {"max_detections": 0},
    ],
)
def test_params_refuse_out_of_range_values(raw: dict[str, object]) -> None:
    """Unknown fields, empty or too long prompts, too many prompts and bad numbers are refused."""
    with pytest.raises(ValidationError):
        BLOCK.parse_params(raw)


@pytest.mark.parametrize(
    ("raw", "rules"),
    [
        ({"model_id": "m", "prompts": ["cat", "dog"]}, []),
        ({}, ["model_required", "prompts_required"]),
        ({"model_id": "m", "prompts": ["cat", "  "]}, ["prompt_empty"]),
        ({"model_id": "m", "prompts": ["Cat", "dog", "cat "]}, ["prompt_repeated"]),
    ],
)
def test_validation_needs_a_model_and_distinct_prompts(raw: dict[str, object], rules: list[str]) -> None:
    """Missing model or prompts, a blank prompt and two prompts with one key are block rules."""
    issues = BLOCK.validate(BLOCK.parse_params(raw), CONTEXT)
    assert [(issue.code, issue.rule) for issue in issues] == [
        (WorkflowErrorCode.BLOCK_RULE, r) for r in rules
    ]
    assert all(
        issue.param == ("model_id" if issue.rule == "model_required" else "prompts") for issue in issues
    )


def test_the_repeated_prompt_is_named() -> None:
    """The message shows the cleaned prompt that repeats."""
    (issue,) = BLOCK.validate(BLOCK.parse_params({"model_id": "m", "prompts": ["a", " Dog", "dog"]}), CONTEXT)
    assert "'Dog' is repeated" in issue.message


def test_detect_params_carry_score_overlap_and_limit() -> None:
    """Detect's detections builder gets the same floor, overlap and limit, keeping every class."""
    params = ZeroShotDetectParams(model_id="m", prompts=("cat",), min_score=0.3, iou_threshold=0.4)
    assert detect_params(params) == DetectParams(
        model_id="m", score_threshold=0.3, iou_threshold=0.4, max_detections=300
    )


def test_output_classes_are_the_class_set_and_the_pure_block_refuses_to_run() -> None:
    """Downstream blocks see the class set; only the worker executor runs the model."""
    assert BLOCK.output_classes(BLOCK.parse_params({}), CONTEXT) == {"cat", "dog"}
    with pytest.raises(WorkflowError, match="runs only in a workflow worker") as caught:
        BLOCK.run({}, BLOCK.parse_params({"model_id": "m"}), CONTEXT)
    assert caught.value.code is WorkflowErrorCode.BLOCK_FAILED and caught.value.node_id == "zs"
