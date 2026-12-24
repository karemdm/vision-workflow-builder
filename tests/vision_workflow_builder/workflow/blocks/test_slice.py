"""Tests for vision_workflow_builder.workflow.blocks.slice."""

import pydantic
import pytest
from tests.fixtures.workflow.detections import CONTEXT

from vision_workflow_builder.workflow.blocks.slice import Slice, tile_reference
from vision_workflow_builder.workflow.errors import WorkflowError
from vision_workflow_builder.workflow.geometry import Box, TransformChain, crop_step, resize_step
from vision_workflow_builder.workflow.ports import ImageRef, ImageValue, TilesValue

BLOCK = Slice()
PARENT = ImageRef(content_hash="img", width=100, height=60)


def cut(params: dict[str, object], image: ImageValue | None = None) -> TilesValue:
    """Run Slice on an image (default 100x60)."""
    value = image or ImageValue(image=PARENT)
    out = BLOCK.run({"image": value}, BLOCK.parse_params(params), CONTEXT)["tiles"]
    assert isinstance(out, TilesValue)
    return out


def origins(tiles: TilesValue) -> list[tuple[float, float, int, int]]:
    """List ``(x0, y0, width, height)`` of each tile in the original image."""
    result = []
    for tile in tiles.items:
        box = tile.transform.box_to_original(Box(0, 0, tile.image.width, tile.image.height))
        assert box is not None
        result.append((box.x0, box.y0, tile.image.width, tile.image.height))
    return result


def test_tiles_overlap_and_edge_tiles_are_shifted_in() -> None:
    """Row by row; the last tile of a row or column ends on the border and none is padded."""
    tiles = cut({"tile_size": 50, "overlap_ratio": 0.2})
    assert origins(tiles) == [
        (0, 0, 50, 50),
        (40, 0, 50, 50),
        (50, 0, 50, 50),
        (0, 10, 50, 50),
        (40, 10, 50, 50),
        (50, 10, 50, 50),
    ]


def test_image_not_larger_than_a_tile_gives_one_tile() -> None:
    """The tile is as large as the image."""
    assert origins(cut({"tile_size": 640})) == [(0, 0, 100, 60)]


def test_full_image_is_added_last_unless_it_is_the_only_tile() -> None:
    """The whole image joins the tiles with the image's own transform; a lone tile is not repeated."""
    tiles = cut({"tile_size": 50, "overlap_ratio": 0, "include_full_image": True})
    assert origins(tiles)[-1] == (0, 0, 100, 60)
    assert len(tiles.items) == 5
    assert tiles.items[-1].image == PARENT
    assert len(cut({"include_full_image": True}).items) == 1


def test_tiles_continue_the_transform_of_a_resized_input() -> None:
    """The tile's chain is the image's chain followed by a crop step."""
    chain = TransformChain((resize_step(200, 120, 100, 60),))
    tiles = cut({"tile_size": 50, "overlap_ratio": 0}, ImageValue(image=PARENT, transform=chain))
    assert tiles.items[1].transform == chain.then(crop_step(50, 0))
    assert origins(tiles)[1] == (100, 0, 50, 50)


def test_empty_image_gives_no_tiles_and_runs_are_deterministic() -> None:
    """An empty image has nothing to cut; the same input gives the same tiles and hashes."""
    assert cut({}, ImageValue()).items == ()
    first, second = cut({"tile_size": 40}), cut({"tile_size": 40})
    assert first == second
    assert len({tile.image.content_hash for tile in first.items}) == len(first.items)


def test_tile_reference_depends_on_parent_frame_and_region() -> None:
    """Each ingredient changes the hash; the size is the region's."""
    base = tile_reference(PARENT, TransformChain(), Box(0, 0, 10, 20))
    assert (base.width, base.height) == (10, 20)
    others = {
        tile_reference(
            ImageRef(content_hash="other", width=100, height=60), TransformChain(), Box(0, 0, 10, 20)
        ),
        tile_reference(PARENT, TransformChain((crop_step(1, 1),)), Box(0, 0, 10, 20)),
        tile_reference(PARENT, TransformChain(), Box(1, 0, 11, 20)),
    }
    assert all(other.content_hash != base.content_hash for other in others)


@pytest.mark.parametrize(
    "params", [{"tile_size": 0}, {"overlap_ratio": 1.0}, {"overlap_ratio": -0.1}, {"x": 1}]
)
def test_invalid_params_are_refused(params: dict[str, object]) -> None:
    """Size at least 1, overlap in [0, 1), no unknown keys."""
    with pytest.raises(pydantic.ValidationError):
        BLOCK.parse_params(params)  # type: ignore[arg-type]


def test_too_many_tiles_fail_the_block() -> None:
    """A tile far too small for the image is refused by the geometry limit."""
    huge = ImageValue(image=ImageRef(content_hash="big", width=100_000, height=100_000))
    with pytest.raises(WorkflowError):
        cut({"tile_size": 10, "overlap_ratio": 0}, huge)
