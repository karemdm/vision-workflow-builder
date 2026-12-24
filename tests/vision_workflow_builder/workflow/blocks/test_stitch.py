"""Tests for vision_workflow_builder.workflow.blocks.stitch."""

import pydantic
import pytest
from tests.fixtures.workflow.blocks import (
    fan_in_registry,
    fan_in_workflow,
    image_source,
    make_catalog,
)

from vision_workflow_builder.workflow.blocks import Slice, Stitch
from vision_workflow_builder.workflow.blocks.stitch import StitchParams
from vision_workflow_builder.workflow.executor import execute
from vision_workflow_builder.workflow.geometry import Box
from vision_workflow_builder.workflow.ports import (
    Detection,
    DetectionsValue,
    ImageRef,
    ImageValue,
    TilesValue,
)
from vision_workflow_builder.workflow.spec import BlockContext

CONTEXT = BlockContext("n", input_classes=frozenset({"car", "person"}))
SLICE = Slice()
STITCH = Stitch()
IMAGE = ImageValue(image=ImageRef(content_hash="img", width=100, height=60))
Object = tuple[tuple[float, float, float, float], str]


def slice_tiles(**params: object) -> TilesValue:
    """Slice the 100x60 image."""
    out = SLICE.run({"image": IMAGE}, SLICE.parse_params(params), CONTEXT)["tiles"]  # type: ignore[arg-type]
    assert isinstance(out, TilesValue)
    return out


def fake_detect(tiles: TilesValue, objects: list[Object], score: float = 0.9) -> DetectionsValue:
    """Detect what lies in each tile: every object clipped to the tile, in the tile's frame."""
    found: list[Detection] = []
    for tile in tiles.items:
        frame = Box(0, 0, tile.image.width, tile.image.height)
        origin = tile.transform.box_to_original(frame)
        assert origin is not None
        for coords, class_id in objects:
            clipped = Box(*coords).intersection(origin)
            if clipped is None:
                continue
            local = tile.transform.box_from_original(clipped)
            found.append(Detection(box=local, class_id=class_id, score=score, transform=tile.transform))
    return DetectionsValue(items=tuple(found))


def stitched(
    detections: DetectionsValue, tiles: TilesValue | None = None, **params: object
) -> list[tuple[tuple[float, float, float, float], str]]:
    """Run Stitch and list ``(box, class)`` of the output."""
    inputs: dict[str, object] = {"detections": detections}
    if tiles is not None:
        inputs["tiles"] = tiles
    out = STITCH.run(inputs, STITCH.parse_params(params), CONTEXT)["detections"]  # type: ignore[arg-type]
    assert isinstance(out, DetectionsValue)
    return [(item.box.as_tuple(), item.class_id) for item in out.items]


def test_slice_detect_stitch_gives_back_the_original_boxes() -> None:
    """Whole objects found by one or two tiles come back once, in full-image coordinates."""
    objects = [((5, 5, 20, 20), "car"), ((60, 30, 90, 55), "person")]
    tiles = slice_tiles(tile_size=50, overlap_ratio=0.2)
    result = stitched(fake_detect(tiles, objects), tiles)
    assert sorted(result) == sorted(((Box(*box).as_tuple(), cls) for box, cls in objects))


def test_object_cut_between_tiles_is_merged_into_the_fuller_box() -> None:
    """The overlap holds the whole object; the pieces cut at the tile borders are dropped."""
    objects: list[Object] = [((30, 5, 60, 25), "car")]
    tiles = slice_tiles(tile_size=50, overlap_ratio=0.5)
    detections = fake_detect(tiles, objects)
    assert len(detections.items) > 1
    assert stitched(detections, tiles) == [((30.0, 5.0, 60.0, 25.0), "car")]


def test_pieces_stay_when_no_tile_holds_the_whole_object() -> None:
    """An object wider than the overlap has no whole box: the two largest pieces stay, the rest go."""
    objects: list[Object] = [((10, 5, 90, 25), "car")]
    tiles = slice_tiles(tile_size=50, overlap_ratio=0.2)
    assert stitched(fake_detect(tiles, objects), tiles) == [
        ((10.0, 5.0, 50.0, 25.0), "car"),
        ((40.0, 5.0, 90.0, 25.0), "car"),
    ]


def test_drop_rule_can_be_turned_off_or_lacks_tiles() -> None:
    """Without the tiles input, or with the option off, only NMS runs and the pieces stay."""
    objects: list[Object] = [((30, 5, 60, 25), "car")]
    tiles = slice_tiles(tile_size=50, overlap_ratio=0.5)
    detections = fake_detect(tiles, objects)
    assert len(stitched(detections)) > 1
    assert len(stitched(detections, tiles, drop_cut_boxes=False)) > 1


def test_cut_rule_is_per_class_unless_agnostic() -> None:
    """A piece is replaced only by a fuller box of its own class, or of any class when agnostic."""
    tiles = slice_tiles(tile_size=50, overlap_ratio=0.5)
    detections = DetectionsValue(
        items=(
            fake_detect(tiles, [((30, 5, 60, 25), "car")]).items
            + fake_detect(tiles, [((30, 5, 60, 25), "person")], score=0.5).items
        )
    )
    per_class = stitched(detections, tiles)
    assert sorted(cls for _, cls in per_class) == ["car", "person"]
    assert len(stitched(detections, tiles, class_agnostic=True)) == 1


def test_full_image_detections_join_the_same_nms() -> None:
    """The full-image source and the tiles give one box per object; the better score wins."""
    tiles = slice_tiles(tile_size=50, overlap_ratio=0.2, include_full_image=True)
    objects: list[Object] = [((5, 5, 20, 20), "car")]
    tile_only = TilesValue(items=tiles.items[:-1])
    full_only = TilesValue(items=tiles.items[-1:])
    merged = DetectionsValue(
        items=fake_detect(tile_only, objects, 0.6).items + fake_detect(full_only, objects, 0.9).items
    )
    out = STITCH.run({"detections": merged, "tiles": tiles}, StitchParams(), CONTEXT)["detections"]
    assert isinstance(out, DetectionsValue)
    assert [(item.box.as_tuple(), item.score, item.transform.steps) for item in out.items] == [
        ((5.0, 5.0, 20.0, 20.0), 0.9, ())
    ]


def test_detections_without_a_known_tile_are_never_cut() -> None:
    """A detection whose transform matches no tile is kept as is."""
    tiles = slice_tiles(tile_size=50, overlap_ratio=0.5)
    lone = DetectionsValue(items=(Detection(box=Box(0, 0, 4, 4), class_id="car"),))
    assert stitched(lone, tiles) == [((0.0, 0.0, 4.0, 4.0), "car")]
    assert stitched(DetectionsValue(), tiles) == []
    assert stitched(lone, TilesValue()) == [((0.0, 0.0, 4.0, 4.0), "car")]


def test_skipped_inputs() -> None:
    """All detections skipped: empty output with the same gate; skipped tiles only switch the rule off."""
    skipped = DetectionsValue(skipped_by="gate")
    out = STITCH.run({"detections": skipped}, StitchParams(), CONTEXT)["detections"]
    assert out == DetectionsValue(skipped_by="gate")
    tiles = slice_tiles(tile_size=50, overlap_ratio=0.5)
    detections = fake_detect(tiles, [((30, 5, 60, 25), "car")])
    off = STITCH.run(
        {"detections": detections, "tiles": TilesValue(skipped_by="gate")}, StitchParams(), CONTEXT
    )["detections"]
    assert isinstance(off, DetectionsValue) and len(off.items) > 1


@pytest.mark.parametrize(
    "params", [{"iou_threshold": 1.5}, {"cut_overlap": 0}, {"cut_overlap": 1.1}, {"x": 1}]
)
def test_invalid_params_are_refused(params: dict[str, object]) -> None:
    """Thresholds stay in range and unknown keys fail."""
    with pytest.raises(pydantic.ValidationError):
        STITCH.parse_params(params)  # type: ignore[arg-type]


def test_workflow_with_two_detection_edges_into_one_input() -> None:
    """Engine: Slice feeds two detectors whose results both enter Stitch's multi-edge input."""
    workflow = fan_in_workflow()
    result = execute(
        workflow,
        fan_in_registry(),
        make_catalog(),
        {"in": image_source(100, 60)},
        model_versions={"d1": "m", "d2": "m"},
    )
    out = result.output("join", "detections")
    assert isinstance(out, DetectionsValue)
    assert len(out.items) == 6
    assert {item.score for item in out.items} == {0.9}
