"""Stitch block: merge the detections found in tiles into one list in the original image.

Every detection is mapped from its own frame (the tile's) to the original image, then:

1. With the optional ``tiles`` input and ``drop_cut_boxes``, a box that touches an inner side of its
   tile (``cut_sides``) is a piece of an object the tile cut. It is dropped when a rival of the same
   class (any class when ``class_agnostic``) stands for it: the rival is larger, covers at least
   ``cut_overlap`` of the piece (``Box.intersection_over_smaller``), scores at least
   ``cut_score_ratio`` times the piece's score and reaches past the tile side where the piece is cut.
   A box that merely contains the piece (a small object inside a larger one, a full-image box that
   is much less confident) therefore never hides it. Rectangles are plain floats and rivals are
   looked up through a uniform grid (as ``nms.py`` does), so thousands of boxes cost well under a
   second. The image size is the extent of the tiles.
2. Greedy NMS across all sources (reusing ``nms.suppress``), per class unless agnostic. Boxes of the
   full image (``include_full_image``) join the same NMS.

Detector contract: a detection's ``transform`` must start with the chain of the tile it was found in
(``tile.transform``); the detector may append its own steps (resize, letterbox) after it, as the
box is then still expressed in a frame derived from the tile. The tile is the one whose chain is the
longest prefix of the detection's chain; a detection that matches no tile is never treated as cut.
The input ``detections`` accepts several edges (their items are joined in a stable order), so the
results of a tile detector and of a full-image detector can both be stitched. Weighted boxes fusion
is not implemented. Region ids are renumbered on the output (``assign_region_ids``, namespaced by
the node id), because ids a detector gave per tile (``det-0`` in every tile) are not unique once the
tiles are merged. The merge rules follow docs/design/02-workflow-engine.md section 6; no code was
copied from karemdm/activelabel or karemdm/continuous-learning, which have no stitching.
"""

from collections.abc import Mapping, Sequence

from pydantic import BaseModel, ConfigDict, Field

from vision_workflow_builder.workflow.blocks.frames import original_boxes
from vision_workflow_builder.workflow.blocks.nms import (
    NmsParams,
    Rect,
    cell_size,
    cells_of,
    rect_of,
    suppress,
)
from vision_workflow_builder.workflow.blocks.region_ids import assign_region_ids
from vision_workflow_builder.workflow.geometry import (
    IDENTITY_CHAIN,
    Affine,
    Box,
    TransformChain,
    cut_sides,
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
        cut_score_ratio: A larger box replaces a cut box only when its score is at least this share
            of the cut box's score (``1.0``: at least as confident; ``0``: any score).
    """

    model_config = ConfigDict(extra="forbid")
    iou_threshold: float = Field(default=0.5, ge=0.0, le=1.0)
    class_agnostic: bool = False
    drop_cut_boxes: bool = True
    cut_overlap: float = Field(default=0.8, gt=0.0, le=1.0)
    cut_score_ratio: float = Field(default=1.0, ge=0.0, le=1.0)


def tile_boxes(tiles: TilesValue) -> dict[tuple[Affine, ...], Box]:
    """Locate every tile in the original image.

    Args:
        tiles: Tiles of the slicing.

    Returns:
        The tile box in original coordinates, by the steps of the tile's transform.
    """
    return {
        tile.transform.steps: map_box(
            tile.transform.to_original(), Box(0.0, 0.0, float(tile.image.width), float(tile.image.height))
        )
        for tile in tiles.items
    }


def tile_of(
    transform: TransformChain, located: dict[tuple[Affine, ...], Box], lengths: Sequence[int]
) -> Box | None:
    """Find the tile a detection was made in: the one whose chain is a prefix of the detection's.

    A detector may append its own steps (resize, letterbox) to the tile's chain, so equality is not
    required. When several tiles match (a full-image tile is a prefix of every other chain) the
    longest chain wins.

    Args:
        transform: Transform chain of the detection.
        located: Tile boxes by chain steps (``tile_boxes``).
        lengths: Chain lengths present among the tiles, longest first.

    Returns:
        The tile box in original coordinates, or ``None`` when no tile matches.
    """
    for length in lengths:
        found = located.get(transform.steps[:length])
        if found is not None:
            return found
    return None


def cut_pieces(
    items: Sequence[Detection], boxes: Sequence[Box], tiles: TilesValue
) -> dict[int, tuple[Box, tuple[bool, bool, bool, bool]]]:
    """Find the detections that touch an inner side of their tile.

    Args:
        items: Detections.
        boxes: Their boxes in the original image.
        tiles: Tiles of the slicing.

    Returns:
        For each cut detection (by index, none when there are no tiles) its tile box and the
        ``(left, top, right, bottom)`` sides it touches.
    """
    located = tile_boxes(tiles)
    if not located:
        return {}
    lengths = sorted({len(steps) for steps in located}, reverse=True)
    width = max(box.x1 for box in located.values())
    height = max(box.y1 for box in located.values())
    by_chain: dict[TransformChain, Box | None] = {}
    pieces: dict[int, tuple[Box, tuple[bool, bool, bool, bool]]] = {}
    for index, item in enumerate(items):
        if item.transform not in by_chain:
            by_chain[item.transform] = tile_of(item.transform, located, lengths)
        tile = by_chain[item.transform]
        if tile is None:
            continue
        sides = cut_sides(boxes[index], tile, width, height)
        if any(sides):
            pieces[index] = (tile, sides)
    return pieces


class RivalIndex:
    """Grid index of detection rectangles, one per class (or one in all when agnostic)."""

    def __init__(self, items: Sequence[Detection], rects: Sequence[Rect], agnostic: bool) -> None:
        """Index every rectangle.

        Args:
            items: Detections (their classes decide the group).
            rects: Their rectangles, in the original image.
            agnostic: Put every class in one group.
        """
        self.size = cell_size(list(rects))
        self.agnostic = agnostic
        self.cells: dict[str | None, dict[tuple[int, int], list[int]]] = {}
        self.huge: dict[str | None, list[int]] = {}
        for index, rect in enumerate(rects):
            group = self.group_of(items[index])
            cells = cells_of(rect, self.size)
            if cells is None:
                self.huge.setdefault(group, []).append(index)
                continue
            grid = self.cells.setdefault(group, {})
            for cell in cells:
                grid.setdefault(cell, []).append(index)

    def group_of(self, item: Detection) -> str | None:
        """Name the group of a detection.

        Args:
            item: A detection.

        Returns:
            ``None`` when agnostic, otherwise its class id.
        """
        return None if self.agnostic else item.class_id

    def near(self, item: Detection, rect: Rect) -> set[int]:
        """List the detections of the item's group that may overlap a rectangle.

        Args:
            item: Detection whose group is searched.
            rect: Rectangle to look around.

        Returns:
            Indexes sharing a grid cell with the rectangle, plus every very large box of the group.
        """
        group = self.group_of(item)
        found = set(self.huge.get(group, ()))
        grid = self.cells.get(group, {})
        cells = cells_of(rect, self.size)
        if cells is None:
            return found.union(index for bucket in grid.values() for index in bucket)
        for cell in cells:
            found.update(grid.get(cell, ()))
        return found


def replaces(
    piece: Rect,
    rival: Rect,
    tile: Box,
    sides: tuple[bool, bool, bool, bool],
    params: StitchParams,
) -> bool:
    """Tell whether a rival box stands for a cut piece.

    The rival must reach past the tile side where the piece is cut (a box that merely contains
    the piece is not a whole object), be larger and cover at least ``cut_overlap`` of the piece. Its
    score is checked by the caller (``cut_score_ratio``).

    Args:
        piece: Rectangle of the cut piece (``rect_of``).
        rival: Rectangle of the rival.
        tile: Tile of the piece, in original coordinates.
        sides: ``(left, top, right, bottom)`` sides of the tile that the piece touches.
        params: Validated parameters.

    Returns:
        ``True`` when the piece is to be dropped in favour of the rival.
    """
    left, top, right, bottom = sides
    if not (
        (left and rival[0] < tile.x0)
        or (top and rival[1] < tile.y0)
        or (right and rival[2] > tile.x1)
        or (bottom and rival[3] > tile.y1)
    ):
        return False
    if rival[4] <= piece[4]:
        return False
    width = min(piece[2], rival[2]) - max(piece[0], rival[0])
    height = min(piece[3], rival[3]) - max(piece[1], rival[1])
    return width > 0 and height > 0 and width * height >= params.cut_overlap * piece[4]


def dropped_pieces(
    items: Sequence[Detection], boxes: Sequence[Box], tiles: TilesValue, params: StitchParams
) -> set[int]:
    """Find the pieces of objects cut by a tile that a fuller box stands for.

    Args:
        items: Detections, each in its own frame (the transform tells its tile).
        boxes: Their boxes in the original image.
        tiles: Tiles of the slicing.
        params: Validated parameters.

    Returns:
        Indexes of the detections to drop.
    """
    pieces = cut_pieces(items, boxes, tiles)
    if not pieces:
        return set()
    rects = [rect_of(box) for box in boxes]
    index = RivalIndex(items, rects, params.class_agnostic)
    dropped: set[int] = set()
    for piece, (tile, sides) in pieces.items():
        floor = items[piece].score * params.cut_score_ratio
        if any(
            other != piece
            and items[other].score >= floor
            and replaces(rects[piece], rects[other], tile, sides, params)
            for other in index.near(items[piece], rects[piece])
        ):
            dropped.add(piece)
    return dropped


def stitch(
    items: Sequence[Detection], tiles: TilesValue | None, params: StitchParams, namespace: str
) -> tuple[Detection, ...]:
    """Map detections to the original image and merge duplicates.

    Args:
        items: Detections of every source, each in its own frame.
        tiles: The slicing, when known.
        params: Validated parameters.
        namespace: Node id, which namespaces the region ids given to the output.

    Returns:
        The merged detections in the original frame, in input order, each with a unique region id.
    """
    boxes = original_boxes(items)
    dropped = dropped_pieces(items, boxes, tiles, params) if params.drop_cut_boxes and tiles else set()
    mapped = tuple(
        item.model_copy(update={"box": box, "transform": IDENTITY_CHAIN})
        for index, (item, box) in enumerate(zip(items, boxes, strict=True))
        if index not in dropped
    )
    nms = NmsParams(iou_threshold=params.iou_threshold, class_agnostic=params.class_agnostic)
    return assign_region_ids(suppress(mapped, nms), namespace, keep_unique=False)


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
        return {"detections": DetectionsValue(items=stitch(found.items, known, params, context.node_id))}
