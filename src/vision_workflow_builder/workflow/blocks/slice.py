"""Slice (SAHI) block: cut an image into overlapping tiles that remember where they came from.

Tiles come from ``tile_grid`` (adapted from karemdm/activelabel, Apache-2.0, see ``geometry.py``):
row by row, left to right, with the last tile of a row or column shifted back so it ends on the
image border. Every tile is whole and none is padded, and an image not larger than a tile gives one
tile as large as the image. With ``include_full_image`` the whole image is added as the last tile
(unless the grid already is that single tile), so a detector sees small and large objects.

The engine is pure, so a tile is a *reference*: its ``ImageRef`` has the size of the tile and a
content hash derived from the parent image and the tile box; the runner cuts the pixels when a
model block needs them. Each tile carries the transform from the original image to its own frame
(the input image's chain followed by a crop step), which Stitch inverts.
"""

from collections.abc import Mapping

from pydantic import BaseModel, ConfigDict, Field

from vision_workflow_builder.workflow.geometry import Box, TransformChain, crop_step, tile_grid
from vision_workflow_builder.workflow.hashing import hash_json
from vision_workflow_builder.workflow.ports import (
    ImageRef,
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


class SliceParams(BaseModel):
    """Parameters of the slicing.

    Attributes:
        tile_size: Side of a square tile in pixels (a tile is never larger than the image).
        overlap_ratio: Share of a tile that the next one covers again, on both axes.
        include_full_image: Also emit the whole image as the last tile.
    """

    model_config = ConfigDict(extra="forbid")
    tile_size: int = Field(default=640, ge=1)
    overlap_ratio: float = Field(default=0.2, ge=0.0, lt=1.0)
    include_full_image: bool = False


def tile_reference(parent: ImageRef, frame: TransformChain, region: Box) -> ImageRef:
    """Describe a tile as a reference to a region of its parent image.

    Args:
        parent: Image that is cut.
        frame: Chain from the original image to the parent's frame.
        region: Tile box in the parent's frame.

    Returns:
        A reference with the tile's size and a hash of parent, frame and region.
    """
    digest = hash_json({"tile_of": parent.content_hash, "frame": frame.to_json(), "box": region.as_tuple()})
    return ImageRef(content_hash=digest, width=round(region.width), height=round(region.height))


def slice_image(image: ImageValue, params: SliceParams) -> tuple[SubImage, ...]:
    """Cut an image into tiles.

    Args:
        image: A non-empty image value.
        params: Validated parameters.

    Returns:
        The tiles in grid order, then the full image when asked for and not already a tile.
    """
    parent = image.image
    assert parent is not None
    grid = tile_grid(parent.width, parent.height, params.tile_size, params.tile_size, params.overlap_ratio)
    tiles = [
        SubImage(
            image=tile_reference(parent, image.transform, region),
            transform=image.transform.then(crop_step(region.x0, region.y0)),
        )
        for region in grid
    ]
    whole = Box(0.0, 0.0, float(parent.width), float(parent.height))
    if params.include_full_image and grid != (whole,):
        tiles.append(SubImage(image=parent, transform=image.transform))
    return tuple(tiles)


class Slice(BlockType[SliceParams]):
    """Cuts an image into overlapping tiles (SAHI-style slicing)."""

    spec = BlockSpec(
        BlockRef("slice", 1),
        BlockCategory.PREPROCESS,
        SliceParams,
        inputs=(PortSpec("image", PortKind.IMAGE),),
        outputs=(PortSpec("tiles", PortKind.TILES),),
    )

    def run(
        self, inputs: Mapping[str, PortValueBase], params: SliceParams, context: BlockContext
    ) -> Mapping[str, PortValueBase]:
        """Slice the image.

        Args:
            inputs: The ``image`` input.
            params: Validated parameters.
            context: Node id and the classes around it.

        Returns:
            The ``tiles`` output (empty for an empty image).
        """
        found = inputs["image"]
        assert isinstance(found, ImageValue)
        if found.image is None:
            return {"tiles": TilesValue()}
        return {"tiles": TilesValue(items=slice_image(found, params))}
