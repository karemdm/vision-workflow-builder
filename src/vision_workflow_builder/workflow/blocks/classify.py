"""Classify block (``classify@1``): image or per-region classification with an imported model.

Like Detect, the block is a model slot: ``model_id`` names a classification model of the registry and
its class set maps the model's class indexes to project classes **by position** (model class ``i``
becomes ``class_set[i]``; model classes past the end of the class set, and ``null`` entries ("Not
used"), are dropped). Scores are the model's probabilities over **all** its classes (a softmax over
the whole output), so dropping a class never raises the others.

Frames: without ``crops`` the block classifies the whole ``image`` and outputs one classification with
``region_id`` ``None``. With the optional ``crops`` input (Crop) it classifies each crop instead and
each classification carries the crop's ``source_region_id``, so Attach labels writes it back onto that
region and Output names the node behind it (``source_node`` / ``source_block``). Connected crops without
any crop give no classification. A crop must be a whole-pixel window of the image (``frame_window``).

Each classification keeps the ``top_k`` best mapped classes scoring at least ``min_score``, best first
(ties by model class index); a frame whose classes all fall below ``min_score`` gives an empty
classification, so the region still shows it was classified.

This module is pure (docs/design/07-block-execution.md): parameters, validation and
``frame_classification``. Running the network lives in ``workers/blocks/classify.py``, registered in
place of this type by the ``workflow.run`` worker; ``Classify.run`` here only refuses to run.
No code was copied from karemdm/activelabel or karemdm/continuous-learning.
"""

from collections.abc import Mapping, Sequence

from pydantic import BaseModel, ConfigDict, Field

from vision_workflow_builder.workflow.blocks.detect import MAX_MODEL_ID_LENGTH
from vision_workflow_builder.workflow.errors import ValidationIssue, WorkflowError, WorkflowErrorCode
from vision_workflow_builder.workflow.model_checks import model_choice_issues
from vision_workflow_builder.workflow.ports import (
    Classification,
    ClassScore,
    CropsValue,
    ImageValue,
    PortKind,
    PortValueBase,
    SubImage,
)
from vision_workflow_builder.workflow.spec import (
    BlockCategory,
    BlockContext,
    BlockRef,
    BlockSpec,
    BlockType,
    PortSpec,
)

MAX_TOP_K = 100


class ClassifyParams(BaseModel):
    """Parameters of the Classify block.

    Attributes:
        model_id: Classification model of the registry the block runs (empty until one is chosen).
        top_k: How many of the best classes each classification keeps.
        min_score: Classes scoring below this are left out.
    """

    model_config = ConfigDict(extra="forbid")
    model_id: str = Field(default="", max_length=MAX_MODEL_ID_LENGTH)
    top_k: int = Field(default=1, ge=1, le=MAX_TOP_K)
    min_score: float = Field(default=0.0, ge=0.0, le=1.0)


def classification_frames(inputs: Mapping[str, PortValueBase]) -> tuple[tuple[SubImage, str | None], ...]:
    """List the frames the classifier runs on and the region each one stands for.

    Args:
        inputs: The ``image`` input and the optional ``crops`` input.

    Returns:
        ``(frame, region id)`` per crop when ``crops`` is connected; otherwise the whole image with no
        region (nothing for an empty image).
    """
    crops = inputs.get("crops")
    if isinstance(crops, CropsValue):
        return tuple((crop, crop.source_region_id) for crop in crops.items)
    image = inputs.get("image")
    if not isinstance(image, ImageValue) or image.image is None:
        return ()
    return ((SubImage(image=image.image, transform=image.transform), None),)


def frame_classification(
    scores: Sequence[float],
    *,
    region_id: str | None,
    class_ids: Sequence[str | None],
    params: ClassifyParams,
) -> Classification:
    """Turn the class scores of one frame into a classification.

    Args:
        scores: Probability of each model class, in model index order.
        region_id: Region the frame stands for (``None`` for the whole image).
        class_ids: The node's class set in index order (model class ``i`` is ``class_ids[i]``; ``None``
            drops it).
        params: Validated parameters.

    Returns:
        The best ``top_k`` mapped classes scoring at least ``min_score``, best first.
    """
    candidates = [
        (min(max(float(score), 0.0), 1.0), index, class_id)
        for index, (score, class_id) in enumerate(zip(scores, class_ids, strict=False))
        if class_id is not None and score >= params.min_score
    ]
    candidates.sort(key=lambda entry: (-entry[0], entry[1]))
    return Classification(
        region_id=region_id,
        top_k=tuple(
            ClassScore(class_id=class_id, score=score) for score, _, class_id in candidates[: params.top_k]
        ),
    )


class Classify(BlockType[ClassifyParams]):
    """Model slot that classifies an image, or each crop of it, with an imported classification model."""

    spec = BlockSpec(
        BlockRef("classify", 1),
        BlockCategory.MODEL,
        ClassifyParams,
        inputs=(
            PortSpec("image", PortKind.IMAGE),
            PortSpec("crops", PortKind.CROPS, required=False),
        ),
        outputs=(PortSpec("classifications", PortKind.CLASSIFICATIONS),),
        class_slot=True,
    )

    def validate(self, params: ClassifyParams, context: BlockContext) -> list[ValidationIssue]:
        """Require a model.

        Args:
            params: Validated parameters.
            context: Node id and the classes around it.

        Returns:
            ``BLOCK_RULE`` issues.
        """
        return model_choice_issues(params.model_id)

    def run(
        self, inputs: Mapping[str, PortValueBase], params: ClassifyParams, context: BlockContext
    ) -> Mapping[str, PortValueBase]:
        """Refuse to run: the network runs only in a worker (``workers/blocks/classify.py``).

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
