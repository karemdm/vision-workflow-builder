"""Zero-shot detect block (``zero_shot_detect@1``): text-prompted detection with an open-vocabulary model.

The block is a model slot like Detect: ``model_id`` names a zero-shot detection model of the registry
(task ``zero_shot_detection``, an OWL-ViT / OWLv2 style ONNX export, see
``docs/dev/ZERO_SHOT_MODELS.md``) and ``prompts`` lists the short texts to look for. Each prompt must be
one of the model's vocabulary entries (the prompts whose text embeddings the export baked into the
graph), matched by ``workflow.prompts.prompt_key`` (spaces collapsed, case folded); the model checks
report a prompt the model does not know when the document is saved. The class set maps the prompts to
project classes **by position** (prompt ``i`` becomes ``class_set[i]``; prompts past the end of the class
set, and ``null`` entries ("Not used"), are dropped), so the class set may never be longer than the
prompt list.

Each box scores ``sigmoid(logit)`` for every prompt and keeps its best prompt (as the OWL-ViT post-
processing does); boxes below ``min_score`` are dropped, then boxes of a prompt overlapping a better one
by more than ``iou_threshold`` (NMS), and at most ``max_detections`` remain per frame.

Frames and the output contract are Detect's (``detection_frames``, ``frame_detections``): the whole
image, or each tile and crop of the optional ``tiles`` and ``crops`` inputs; detections carry their
frame's transform, ids ``<node>-t<frame>-<n>``, best first. So NMS, Crop, Stitch and Output take them
as they take Detect's.

This module is pure (docs/design/07-block-execution.md). Running the network lives in
``workers/blocks/zero_shot_detect.py``, registered in place of this type by the ``workflow.run`` worker;
``ZeroShotDetect.run`` here only refuses to run.
No code was copied from karemdm/activelabel or karemdm/continuous-learning.
"""

from collections.abc import Mapping
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field

from vision_workflow_builder.workflow.blocks.detect import MAX_DETECTIONS, MAX_MODEL_ID_LENGTH, DetectParams
from vision_workflow_builder.workflow.errors import ValidationIssue, WorkflowError, WorkflowErrorCode
from vision_workflow_builder.workflow.model_checks import model_choice_issues
from vision_workflow_builder.workflow.ports import PortKind, PortValueBase
from vision_workflow_builder.workflow.prompts import MAX_PROMPT_LENGTH, clean_prompt, prompt_key
from vision_workflow_builder.workflow.spec import (
    BlockCategory,
    BlockContext,
    BlockRef,
    BlockSpec,
    BlockType,
    PortSpec,
)

MAX_PROMPTS = 100
PROMPTS_PARAM = "prompts"

Prompt = Annotated[str, Field(min_length=1, max_length=MAX_PROMPT_LENGTH)]


class ZeroShotDetectParams(BaseModel):
    """Parameters of the Zero-shot detect block.

    Attributes:
        model_id: Zero-shot detection model of the registry the block runs (empty until one is chosen).
        prompts: Texts to look for, each one of the model's vocabulary entries; prompt ``i`` maps to the
            ``i``-th class of the block's class set.
        min_score: Lowest score kept (open-vocabulary scores are low: 0.1 is a usual start).
        iou_threshold: Two boxes of a prompt overlapping more than this are merged by NMS (best kept).
        max_detections: Most detections kept per frame, best first.
    """

    model_config = ConfigDict(extra="forbid")
    model_id: str = Field(default="", max_length=MAX_MODEL_ID_LENGTH)
    prompts: tuple[Prompt, ...] = Field(default=(), max_length=MAX_PROMPTS)
    min_score: float = Field(default=0.1, ge=0.0, le=1.0)
    iou_threshold: float = Field(default=0.5, ge=0.0, le=1.0)
    max_detections: int = Field(default=300, ge=1, le=MAX_DETECTIONS)


def detect_params(params: ZeroShotDetectParams) -> DetectParams:
    """Express the parameters as Detect's, to build detections with ``frame_detections``.

    Args:
        params: Validated parameters.

    Returns:
        Detect parameters with the same model, score floor, overlap and limit, keeping every class.
    """
    return DetectParams(
        model_id=params.model_id,
        score_threshold=params.min_score,
        iou_threshold=params.iou_threshold,
        max_detections=params.max_detections,
    )


def prompt_issues(prompts: tuple[str, ...]) -> list[ValidationIssue]:
    """Check the prompts on their own (the model checks match them to the vocabulary).

    Args:
        prompts: The block's prompts.

    Returns:
        ``BLOCK_RULE`` issues: ``prompts_required`` for none, ``prompt_empty`` for one made only of
        spaces, ``prompt_repeated`` for two with the same key.
    """
    if not prompts:
        return [_issue("add at least one prompt", "prompts_required")]
    if any(not clean_prompt(prompt) for prompt in prompts):
        return [_issue("a prompt is empty", "prompt_empty")]
    keys = [prompt_key(prompt) for prompt in prompts]
    if len(set(keys)) != len(keys):
        repeated = next(prompt for prompt, key in zip(prompts, keys, strict=True) if keys.count(key) > 1)
        return [_issue(f"prompt {clean_prompt(repeated)!r} is repeated", "prompt_repeated")]
    return []


def _issue(message: str, rule: str) -> ValidationIssue:
    """Build a block rule issue on the ``prompts`` parameter.

    Args:
        message: What is wrong.
        rule: Stable rule key.

    Returns:
        The issue.
    """
    return ValidationIssue(WorkflowErrorCode.BLOCK_RULE, message, param=PROMPTS_PARAM, rule=rule)


class ZeroShotDetect(BlockType[ZeroShotDetectParams]):
    """Model slot that finds the objects text prompts describe, with an open-vocabulary detector."""

    spec = BlockSpec(
        BlockRef("zero_shot_detect", 1),
        BlockCategory.MODEL,
        ZeroShotDetectParams,
        inputs=(
            PortSpec("image", PortKind.IMAGE),
            PortSpec("tiles", PortKind.TILES, required=False),
            PortSpec("crops", PortKind.CROPS, required=False),
        ),
        outputs=(PortSpec("detections", PortKind.DETECTIONS),),
        class_slot=True,
    )

    def validate(self, params: ZeroShotDetectParams, context: BlockContext) -> list[ValidationIssue]:
        """Require a model and usable prompts.

        Args:
            params: Validated parameters.
            context: Node id and the classes around it.

        Returns:
            ``BLOCK_RULE`` issues.
        """
        return [*model_choice_issues(params.model_id), *prompt_issues(params.prompts)]

    def run(
        self, inputs: Mapping[str, PortValueBase], params: ZeroShotDetectParams, context: BlockContext
    ) -> Mapping[str, PortValueBase]:
        """Refuse to run: the network runs only in a worker (``workers/blocks/zero_shot_detect.py``).

        Args:
            inputs: Values of the connected data inputs.
            params: Validated parameters.
            context: Node id and the classes around it.

        Returns:
            Never returns.

        Raises:
            WorkflowError: Always, ``BLOCK_FAILED``.
        """
        raise WorkflowError(
            WorkflowErrorCode.BLOCK_FAILED,
            f"{self.spec.ref} runs only in a workflow worker with its model executor",
            node_id=context.node_id,
        )
