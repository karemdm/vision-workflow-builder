"""Detect block (``detect@1``): object detection with an imported model, its type and output contract.

The block is a model slot: its ``model_id`` names a model of the registry (``models/``) and its class
set maps the model's class indexes to project classes **by position** (model class ``i`` becomes
``class_set[i]``; model classes past the end of the class set, and entries that are ``null`` ("Not
used"), are dropped). The model version enters
the node's cache key through the ``model_versions`` given to the planner, so importing another file
never reuses cached outputs.

This module is pure (docs/design/07-block-execution.md): it holds the parameters, validation and
``frame_detections``, which turns what a model found in one frame into ``Detection`` values. Running
the network lives in ``workers/blocks/detect.py``, which the ``workflow.run`` worker registers in
place of this type; ``Detect.run`` here only refuses to run.

Frames: the required ``image`` input is the picture the pixels come from. Without ``tiles`` or
``crops`` the block detects in that whole image (frame 0). With the optional ``tiles`` (Slice) or
``crops`` (Crop) input it detects in each sub-image instead (tiles first, then crops), cut from the
image by the window ``frame_window`` reads from the sub-image's transform chain.

Output contract (docs/design/02-workflow-engine.md §6): every detection carries the ``transform`` of
the frame it was found in (the image's chain, or the tile's or crop's), boxes in that frame's pixels,
so Stitch and the other blocks map them back to the original image; ids are
``<node>-t<frame>-<n>``, unique in the output and prefixed by the frame (tile) index; detections are
ordered by descending score, then box, then class, so equal inputs give equal outputs.
No code was copied from karemdm/activelabel or karemdm/continuous-learning.
"""

from collections.abc import Mapping, Sequence

from pydantic import BaseModel, ConfigDict, Field

from vision_workflow_builder.workflow.errors import ValidationIssue, WorkflowError, WorkflowErrorCode
from vision_workflow_builder.workflow.geometry import IDENTITY, Affine, Box, TransformChain
from vision_workflow_builder.workflow.ports import (
    CropsValue,
    Detection,
    ImageValue,
    PortKind,
    PortValueBase,
    SubImage,
    TilesValue,
)
from vision_workflow_builder.workflow.spec import (
    BlockCategory,
    BlockContext,
    BlockRef,
    BlockSpec,
    BlockType,
    PortSpec,
)

MAX_MODEL_ID_LENGTH = 64
MAX_DETECTIONS = 10_000
WINDOW_TOLERANCE = 1e-9
"""Largest distance from a whole pixel (and from a unit scale) that still reads as a pixel window."""

Window = tuple[int, int, int, int]
"""Integer pixel window ``(x0, y0, x1, y1)`` of a frame in its image, half-open."""


class DetectParams(BaseModel):
    """Parameters of the Detect block.

    Attributes:
        model_id: Model of the registry the block runs (empty until one is chosen).
        score_threshold: Lowest score kept.
        iou_threshold: Two boxes of a class overlapping more than this are merged by NMS (best kept).
        max_detections: Most detections kept per frame, best first.
        classes: Class ids to keep, from the block's class set; empty keeps every class.
    """

    model_config = ConfigDict(extra="forbid")
    model_id: str = Field(default="", max_length=MAX_MODEL_ID_LENGTH)
    score_threshold: float = Field(default=0.25, ge=0.0, le=1.0)
    iou_threshold: float = Field(default=0.7, ge=0.0, le=1.0)
    max_detections: int = Field(default=300, ge=1, le=MAX_DETECTIONS)
    classes: tuple[str, ...] = ()


def region_id(node_id: str, frame_index: int, number: int) -> str:
    """Build the region id of one detection.

    Args:
        node_id: Id of the Detect node.
        frame_index: Index of the frame (tile) the detection was found in.
        number: Rank of the detection in its frame.

    Returns:
        ``<node>-t<frame>-<n>``.
    """
    return f"{node_id}-t{frame_index}-{number}"


def detection_frames(inputs: Mapping[str, PortValueBase]) -> tuple[SubImage, ...]:
    """List the frames the detector runs on.

    Args:
        inputs: The ``image`` input and the optional ``tiles`` and ``crops`` inputs.

    Returns:
        The tiles then the crops when either input is connected; otherwise the whole image as one
        frame (none for an empty image).
    """
    subs = [value for value in (inputs.get("tiles"), inputs.get("crops")) if value is not None]
    if subs:
        return tuple(
            item for value in subs if isinstance(value, TilesValue | CropsValue) for item in value.items
        )
    image = inputs.get("image")
    if not isinstance(image, ImageValue) or image.image is None:
        return ()
    return (SubImage(image=image.image, transform=image.transform),)


def is_whole(value: float) -> bool:
    """Tell whether a number is a whole number, within ``WINDOW_TOLERANCE``.

    Args:
        value: Number to check.

    Returns:
        ``True`` when it is close to an integer.
    """
    return abs(value - round(value)) <= WINDOW_TOLERANCE


def frame_window(image: ImageValue, frame: SubImage) -> Window | None:
    """Locate a frame in the pixels of its image.

    The step from the image's frame to the sub-image's frame must be a translation by whole pixels
    (what Slice and Crop record), so the frame is a plain cut of the image.

    Args:
        image: A non-empty image value the frame was cut from.
        frame: The tile, crop or whole image.

    Returns:
        The window in image pixels, or ``None`` when the step is not a whole-pixel translation or the
        window does not lie inside the image.
    """
    assert image.image is not None
    step: Affine = image.transform.to_original().then(frame.transform.forward())
    linear = Affine(step.a, step.b, 0.0, step.d, step.e, 0.0)
    if not linear.is_close(IDENTITY, WINDOW_TOLERANCE) or not (is_whole(step.c) and is_whole(step.f)):
        return None
    x0, y0 = -round(step.c), -round(step.f)
    x1, y1 = x0 + frame.image.width, y0 + frame.image.height
    if min(x0, y0) < 0 or x1 > image.image.width or y1 > image.image.height:
        return None
    return x0, y0, x1, y1


def frame_detections(
    found: Sequence[tuple[Box, int, float]],
    *,
    frame: TransformChain,
    frame_index: int,
    class_ids: Sequence[str | None],
    params: DetectParams,
    node_id: str,
) -> tuple[Detection, ...]:
    """Turn what a model found in one frame into detections.

    Args:
        found: ``(box in frame pixels, model class index, score)`` per candidate (after NMS).
        frame: Chain from the original image to the frame; every detection carries it.
        frame_index: Index of the frame (0 for a whole image).
        class_ids: The node's class set in index order (model class ``i`` is ``class_ids[i]``; ``None``
            drops it).
        params: Validated parameters.
        node_id: Id of the Detect node.

    Returns:
        The detections, best first, at most ``max_detections``.
    """
    keep = frozenset(params.classes)
    candidates = [
        (box, class_id, min(max(score, 0.0), 1.0))
        for box, index, score in found
        if 0 <= index < len(class_ids)
        and (class_id := class_ids[index]) is not None
        and score >= params.score_threshold
        and (not keep or class_id in keep)
    ]
    candidates.sort(key=lambda entry: (-entry[2], entry[0].as_tuple(), entry[1]))
    return tuple(
        Detection(
            box=box,
            class_id=class_id,
            score=score,
            region_id=region_id(node_id, frame_index, number),
            transform=frame,
        )
        for number, (box, class_id, score) in enumerate(candidates[: params.max_detections])
    )


class Detect(BlockType[DetectParams]):
    """Model slot that finds objects in an image with an imported detection model."""

    spec = BlockSpec(
        BlockRef("detect", 1),
        BlockCategory.MODEL,
        DetectParams,
        inputs=(
            PortSpec("image", PortKind.IMAGE),
            PortSpec("tiles", PortKind.TILES, required=False),
            PortSpec("crops", PortKind.CROPS, required=False),
        ),
        outputs=(PortSpec("detections", PortKind.DETECTIONS),),
        class_slot=True,
    )

    def validate(self, params: DetectParams, context: BlockContext) -> list[ValidationIssue]:
        """Require a model and classes that belong to the block's class set.

        Args:
            params: Validated parameters.
            context: Node id and the classes around it.

        Returns:
            ``BLOCK_RULE`` issues.
        """
        issues: list[ValidationIssue] = []
        if not params.model_id:
            issues.append(
                ValidationIssue(
                    WorkflowErrorCode.BLOCK_RULE, "choose a model", param="model_id", rule="model_required"
                )
            )
        unknown = sorted(set(params.classes) - context.class_set)
        if unknown:
            issues.append(
                ValidationIssue(
                    WorkflowErrorCode.BLOCK_RULE,
                    f"class {unknown[0]!r} is not in the block's class set",
                    param="classes",
                    rule="class_not_in_set",
                )
            )
        return issues

    def output_classes(self, params: DetectParams, context: BlockContext) -> frozenset[str]:
        """Return the classes the detections can carry.

        Args:
            params: Validated parameters.
            context: Node id and the classes around it.

        Returns:
            The class set, narrowed to ``classes`` when given.
        """
        return context.class_set & frozenset(params.classes) if params.classes else context.class_set

    def run(
        self, inputs: Mapping[str, PortValueBase], params: DetectParams, context: BlockContext
    ) -> Mapping[str, PortValueBase]:
        """Refuse to run: the network runs only in a worker (``workers/blocks/detect.py``).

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
