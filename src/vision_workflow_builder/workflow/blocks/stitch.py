"""Stitch block: merge the detections found in tiles into one list in the original image.

Every detection is mapped from its own frame (the tile's) to the original image, then:

1. With the optional ``tiles`` input and ``drop_cut_boxes``, a box that touches an inner side of its
   tile (``is_cut_by_tile``) is dropped when a larger box of the same class (any class when
   ``class_agnostic``) covers at least ``cut_overlap`` of it (``Box.intersection_over_smaller``):
   it is the piece of an object cut by the tile and a fuller one exists. The tile of a detection is
   the one whose transform equals the detection's; the image size is the extent of the tiles.
2. Greedy NMS across all sources (reusing ``nms.suppress``), per class unless agnostic. Boxes of the
   full image (``include_full_image``) join the same NMS.

The input ``detections`` accepts several edges (their items are joined in a stable order), so the
results of a tile detector and of a full-image detector can both be stitched. Weighted boxes fusion
is not implemented. The merge rules follow docs/design/02-workflow-engine.md section 6; no code was
copied from karemdm/activelabel or karemdm/continuous-learning, which have no stitching.
"""

from collections.abc import Mapping, Sequence

from pydantic import BaseModel, ConfigDict, Field

from vision_workflow_builder.workflow.blocks.frames import original_boxes
from vision_workflow_builder.workflow.blocks.nms import NmsParams, suppress
from vision_workflow_builder.workflow.geometry import (
    IDENTITY_CHAIN,
    Box,
    TransformChain,
    is_cut_by_tile,
    map_box,
)
from vision_workflow_builder.workflow.ports import (
    Detection,
    DetectionsValue,
    PortKind,
    PortValueBase,
    TilesValue,
)
from vision_workflow_builder.workflow.spec import (
    BlockCategory,
    BlockContext,
    BlockRef,
    BlockSpec,
    BlockType,
    PortSpec,
    SkipPolicy,
)


class StitchParams(BaseModel):
    """Parameters of the stitching.

    Attributes:
        iou_threshold: Boxes overlapping a kept box by more than this IoU are dropped (NMS).
        class_agnostic: Merge boxes of different classes too; otherwise each class on its own.
        drop_cut_boxes: Drop boxes cut by a tile border when a fuller one exists (needs ``tiles``).
        cut_overlap: Share of a cut box that a larger box must cover to replace it.
    """

    model_config = ConfigDict(extra="forbid")
    iou_threshold: float = Field(default=0.5, ge=0.0, le=1.0)
    class_agnostic: bool = False
    drop_cut_boxes: bool = True
    cut_overlap: float = Field(default=0.8, gt=0.0, le=1.0)


def tile_boxes(tiles: TilesValue) -> dict[TransformChain, Box]:
    """Locate every tile in the original image.

    Args:
        tiles: Tiles of the slicing.

    Returns:
        The tile box in original coordinates, by the tile's transform.
    """
    return {
        tile.transform: map_box(
            tile.transform.to_original(), Box(0.0, 0.0, float(tile.image.width), float(tile.image.height))
        )
        for tile in tiles.items
    }


def cut_indexes(items: Sequence[Detection], boxes: Sequence[Box], tiles: TilesValue) -> list[int]:
    """Find the detections that touch an inner side of their tile.

    Args:
        items: Detections.
        boxes: Their boxes in the original image.
        tiles: Tiles of the slicing.

    Returns:
        Indexes of the cut detections (none when there are no tiles).
    """
    located = tile_boxes(tiles)
    if not located:
        return []
    width = max(box.x1 for box in located.values())
    height = max(box.y1 for box in located.values())
    return [
        index
        for index, item in enumerate(items)
        if item.transform in located and is_cut_by_tile(boxes[index], located[item.transform], width, height)
    ]


def dropped_pieces(
    items: Sequence[Detection], boxes: Sequence[Box], tiles: TilesValue, params: StitchParams
) -> set[int]:
    """Find the pieces of objects cut by a tile that a fuller box covers.

    Args:
        items: Detections, each in its own frame (the transform tells its tile).
        boxes: Their boxes in the original image.
        tiles: Tiles of the slicing.
        params: Validated parameters.

    Returns:
        Indexes of the detections to drop.
    """
    dropped: set[int] = set()
    for index in cut_indexes(items, boxes, tiles):
        for other, rival in enumerate(items):
            if (
                other != index
                and (params.class_agnostic or rival.class_id == items[index].class_id)
                and boxes[other].area > boxes[index].area
                and boxes[index].intersection_over_smaller(boxes[other]) >= params.cut_overlap
            ):
                dropped.add(index)
                break
    return dropped


def stitch(
    items: Sequence[Detection], tiles: TilesValue | None, params: StitchParams
) -> tuple[Detection, ...]:
    """Map detections to the original image and merge duplicates.

    Args:
        items: Detections of every source, each in its own frame.
        tiles: The slicing, when known.
        params: Validated parameters.

    Returns:
        The merged detections in the original frame, in input order.
    """
    boxes = original_boxes(items)
    dropped = dropped_pieces(items, boxes, tiles, params) if params.drop_cut_boxes and tiles else set()
    mapped = tuple(
        item.model_copy(update={"box": box, "transform": IDENTITY_CHAIN})
        for index, (item, box) in enumerate(zip(items, boxes, strict=True))
        if index not in dropped
    )
    nms = NmsParams(iou_threshold=params.iou_threshold, class_agnostic=params.class_agnostic)
    return suppress(mapped, nms)


class Stitch(BlockType[StitchParams]):
    """Merges the detections of tiles into the original image."""

    spec = BlockSpec(
        BlockRef("stitch", 1),
        BlockCategory.REGIONS,
        StitchParams,
        inputs=(
            PortSpec("detections", PortKind.DETECTIONS, multiple=True),
            PortSpec("tiles", PortKind.TILES, required=False),
        ),
        outputs=(PortSpec("detections", PortKind.DETECTIONS),),
        skip_policy=SkipPolicy.RUN,
    )

    def run(
        self, inputs: Mapping[str, PortValueBase], params: StitchParams, context: BlockContext
    ) -> Mapping[str, PortValueBase]:
        """Stitch the detections.

        A skipped ``detections`` input (every edge skipped) gives an empty output marked with the
        same gate; a skipped ``tiles`` input only turns the cut-box rule off.

        Args:
            inputs: The ``detections`` input (all edges joined) and the optional ``tiles``.
            params: Validated parameters.
            context: Node id and the classes around it.

        Returns:
            The ``detections`` output.
        """
        found = inputs["detections"]
        assert isinstance(found, DetectionsValue)
        if found.is_skipped:
            return {"detections": DetectionsValue(skipped_by=found.skipped_by)}
        tiles = inputs.get("tiles")
        known = tiles if isinstance(tiles, TilesValue) and not tiles.is_skipped else None
        return {"detections": DetectionsValue(items=stitch(found.items, known, params))}
