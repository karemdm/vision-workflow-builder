"""Crop block: cut one sub-image per detection, with padding and an optional square window.

Each detection box (in whatever frame it came from) is mapped to the original image, then into the
frame of the input image, grown by ``pad_ratio`` of its own width and height plus ``pad_pixels`` on
every side, optionally made square, and clipped to the image. The window is rounded outwards to whole
pixels (a square one keeps its integer side). A square window that would stick out of the image is
shifted back inside when the image is large enough, so the object is not cut off centre; only when
the image is smaller than the square is it clipped. A detection without a ``region_id`` (or sharing
one) gets a content-derived id (``assign_region_ids``) that Attach labels derives the same way, so no
region is dropped for lacking one. Detections whose box lies outside the image (padding does not
bring it back) are skipped.
The block makes no pixels (``workflow/`` is pure): like Slice, each crop is a virtual sub-image whose
``content_hash`` is derived from its parent and window, and whose ``transform`` is the image's chain
followed by the crop offset; the runner cuts the pixels. No code was copied from karemdm/activelabel
or karemdm/continuous-learning, which have no crop block.
"""

import math
from collections.abc import Mapping

from pydantic import BaseModel, ConfigDict, Field

from vision_workflow_builder.workflow.blocks.frames import original_boxes
from vision_workflow_builder.workflow.blocks.region_ids import AUTO_NAMESPACE, assign_region_ids
from vision_workflow_builder.workflow.geometry import Box, crop_step, map_box, round_half_up
from vision_workflow_builder.workflow.ports import (
    CropsValue,
    DetectionsValue,
    ImageRef,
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

Window = tuple[int, int, int, int]
"""Integer pixel window ``(x0, y0, x1, y1)``, half-open."""


class CropParams(BaseModel):
    """Parameters of the crop.

    Attributes:
        pad_ratio: Padding added on each side, as a fraction of the box width (left, right) and
            height (top, bottom).
        pad_pixels: Padding added on each side, in pixels, on top of ``pad_ratio``.
        square: Make the window square (the longer padded side, centred on the box).
    """

    model_config = ConfigDict(extra="forbid")
    pad_ratio: float = Field(default=0.1, ge=0.0, le=10.0, allow_inf_nan=False)
    pad_pixels: float = Field(default=0.0, ge=0.0, le=10000.0, allow_inf_nan=False)
    square: bool = False


def padded(box: Box, params: CropParams) -> Box:
    """Grow a box by the padding.

    Args:
        box: Box in the image frame.
        params: Validated parameters.

    Returns:
        The padded box (not clipped).
    """
    pad_x = box.width * params.pad_ratio + params.pad_pixels
    pad_y = box.height * params.pad_ratio + params.pad_pixels
    return Box(box.x0 - pad_x, box.y0 - pad_y, box.x1 + pad_x, box.y1 + pad_y)


def square_span(low: float, high: float, side: int, limit: int) -> tuple[int, int]:
    """Place a span of a given integer side on the centre of ``[low, high]`` inside ``[0, limit]``.

    Args:
        low: Start of the interval to centre on.
        high: End of the interval to centre on.
        side: Integer length of the span.
        limit: Image size along the axis.

    Returns:
        The span, shifted inside the image when ``side <= limit``, otherwise clipped to the image.
    """
    if side >= limit:
        return 0, limit
    start = min(max(round_half_up((low + high) / 2 - side / 2), 0), limit - side)
    return start, start + side


def window_of(box: Box, params: CropParams, width: int, height: int) -> Window | None:
    """Compute the crop window of one box.

    Args:
        box: Detection box in the frame of the input image.
        params: Validated parameters.
        width: Input image width.
        height: Input image height.

    Returns:
        The integer window, or ``None`` when the box itself (before padding) leaves no area inside
        the image.
    """
    if box.clip(width, height) is None:
        return None
    grown = padded(box, params)
    if params.square:
        side = math.ceil(max(grown.width, grown.height))
        x0, x1 = square_span(grown.x0, grown.x1, side, width)
        y0, y1 = square_span(grown.y0, grown.y1, side, height)
        return x0, y0, x1, y1
    clipped = grown.clip(width, height)
    assert clipped is not None
    return math.floor(clipped.x0), math.floor(clipped.y0), math.ceil(clipped.x1), math.ceil(clipped.y1)


def cut(parent: ImageValue, ref: ImageRef, window: Window, region_id: str) -> SubImage:
    """Describe the crop of one window.

    Args:
        parent: The input image value (its transform is the start of the crop's chain).
        ref: The input image.
        window: Integer window in the image frame.
        region_id: Region the crop belongs to.

    Returns:
        The virtual sub-image.
    """
    x0, y0, x1, y1 = window
    return SubImage(
        image=ImageRef(
            content_hash=f"{ref.content_hash}:crop:{x0},{y0},{x1},{y1}", width=x1 - x0, height=y1 - y0
        ),
        transform=parent.transform.then(crop_step(x0, y0)),
        source_region_id=region_id,
    )


class Crop(BlockType[CropParams]):
    """Cuts a padded, optionally square, sub-image around every detection."""

    spec = BlockSpec(
        BlockRef("crop", 1),
        BlockCategory.REGIONS,
        CropParams,
        inputs=(PortSpec("image", PortKind.IMAGE), PortSpec("detections", PortKind.DETECTIONS)),
        outputs=(PortSpec("crops", PortKind.CROPS),),
    )

    def run(
        self, inputs: Mapping[str, PortValueBase], params: CropParams, context: BlockContext
    ) -> Mapping[str, PortValueBase]:
        """Crop every detection that lies inside the image.

        Args:
            inputs: The ``image`` and ``detections`` inputs.
            params: Validated parameters.
            context: Node id and the classes around it.

        Returns:
            The ``crops`` output, in detection order.
        """
        image, found = inputs["image"], inputs["detections"]
        assert isinstance(image, ImageValue) and isinstance(found, DetectionsValue)
        ref = image.image
        if ref is None:
            return {"crops": CropsValue()}
        forward = image.transform.forward()
        crops: list[SubImage] = []
        regions = assign_region_ids(found.items, AUTO_NAMESPACE)
        for item, box in zip(regions, original_boxes(regions), strict=True):
            assert item.region_id is not None
            window = window_of(map_box(forward, box), params, ref.width, ref.height)
            if window is not None:
                crops.append(cut(image, ref, window, item.region_id))
        return {"crops": CropsValue(items=tuple(crops))}
