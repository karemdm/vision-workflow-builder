"""Semantic segmentation block (``segment_semantic@1``): a class for every pixel, with an imported model.

Like Detect and Classify, the block is a model slot: ``model_id`` names a semantic segmentation model of
the registry and its class set maps the model's class indexes to project classes **by position** (model
class ``i`` becomes ``class_set[i]``; model classes past the end of the class set, and ``null`` entries
("Not used", typically the model's background class), are dropped). Every pixel takes the model class
with the highest probability over **all** the model's classes; a pixel whose best class is dropped, or
whose best probability is below ``min_score``, gets no class (it is never given its second-best class).

Frames: without ``crops`` the block segments the whole ``image``. With the optional ``crops`` input
(Crop) it segments each crop and puts its classes back at the crop's place in the image; pixels outside
every crop get no class, and where crops overlap a pixel takes the class of the crop that is the most
confident there. A crop must be a whole-pixel window of the image (``frame_window``). Either way the
output ``semantic_mask`` covers the whole original image (an empty transform chain): one RLE mask per
class present, with the mean probability of the class over its pixels as score. A class with fewer than
``min_area`` pixels is left out.

This module is pure (docs/design/07-block-execution.md): parameters, validation and ``semantic_value``.
Running the network and mapping its grid back to the image lives in
``workers/blocks/segment_semantic.py``, registered in place of this type by the ``workflow.run``
worker; ``SegmentSemantic.run`` here only refuses to run.
No code was copied from karemdm/activelabel or karemdm/continuous-learning.
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass

from pydantic import BaseModel, ConfigDict, Field

from vision_workflow_builder.workflow.blocks.detect import MAX_MODEL_ID_LENGTH
from vision_workflow_builder.workflow.errors import ValidationIssue, WorkflowError, WorkflowErrorCode
from vision_workflow_builder.workflow.model_checks import model_choice_issues
from vision_workflow_builder.workflow.ports import (
    ClassMask,
    PortKind,
    PortValueBase,
    RleMask,
    SemanticMaskValue,
)
from vision_workflow_builder.workflow.spec import (
    BlockCategory,
    BlockContext,
    BlockRef,
    BlockSpec,
    BlockType,
    PortSpec,
)

MAX_MIN_AREA = 1 << 30
"""Largest ``min_area``: the pixels of the largest mask (``ports.MAX_MASK_PIXELS``)."""


class SegmentSemanticParams(BaseModel):
    """Parameters of the Semantic segmentation block.

    Attributes:
        model_id: Semantic segmentation model of the registry the block runs (empty until one is chosen).
        min_score: Pixels whose best class has a lower probability get no class.
        min_area: Classes covering fewer pixels of the original image are left out.
    """

    model_config = ConfigDict(extra="forbid")
    model_id: str = Field(default="", max_length=MAX_MODEL_ID_LENGTH)
    min_score: float = Field(default=0.0, ge=0.0, le=1.0)
    min_area: int = Field(default=0, ge=0, le=MAX_MIN_AREA)


@dataclass(frozen=True)
class FoundClass:
    """The pixels the network gave one model class, over the whole original image.

    Attributes:
        index: Model class index.
        mask: Its pixels.
        score: Mean probability of the class over its pixels.
    """

    index: int
    mask: RleMask
    score: float


def class_of(class_ids: Sequence[str | None], index: int) -> str | None:
    """Give the project class of a model class.

    Args:
        class_ids: The node's class set in index order (``None``: "Not used").
        index: Model class index.

    Returns:
        Its project class, or ``None`` when it is dropped ("Not used" or past the end of the class set).
    """
    return class_ids[index] if 0 <= index < len(class_ids) else None


def semantic_value(
    found: Sequence[FoundClass], class_ids: Sequence[str | None], params: SegmentSemanticParams
) -> SemanticMaskValue:
    """Turn the pixels of each model class into the block's output.

    Args:
        found: Pixels of each model class present, over the whole original image.
        class_ids: The node's class set in index order (model class ``i`` is ``class_ids[i]``; ``None``
            drops it).
        params: Validated parameters.

    Returns:
        One mask per kept class with at least ``min_area`` pixels, in model class order.
    """
    kept = [
        ClassMask(class_id=class_id, mask=entry.mask, score=min(max(entry.score, 0.0), 1.0))
        for entry in sorted(found, key=lambda item: item.index)
        if (class_id := class_of(class_ids, entry.index)) is not None
        and entry.mask.area >= max(params.min_area, 1)
    ]
    return SemanticMaskValue(masks=tuple(kept))


class SegmentSemantic(BlockType[SegmentSemanticParams]):
    """Model slot that gives every pixel of an image, or of each crop, a class with an imported model."""

    spec = BlockSpec(
        BlockRef("segment_semantic", 1),
        BlockCategory.MODEL,
        SegmentSemanticParams,
        inputs=(
            PortSpec("image", PortKind.IMAGE),
            PortSpec("crops", PortKind.CROPS, required=False),
        ),
        outputs=(PortSpec("semantic_mask", PortKind.SEMANTIC_MASK),),
        class_slot=True,
    )

    def validate(self, params: SegmentSemanticParams, context: BlockContext) -> list[ValidationIssue]:
        """Require a model.

        Args:
            params: Validated parameters.
            context: Node id and the classes around it.

        Returns:
            ``BLOCK_RULE`` issues.
        """
        return model_choice_issues(params.model_id)

    def run(
        self, inputs: Mapping[str, PortValueBase], params: SegmentSemanticParams, context: BlockContext
    ) -> Mapping[str, PortValueBase]:
        """Refuse to run: the network runs only in a worker (``workers/blocks/segment_semantic.py``).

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
