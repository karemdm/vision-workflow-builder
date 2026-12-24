"""Tests for vision_workflow_builder.workflow.blocks.stitch."""

import random

import pydantic
import pytest
from tests.fixtures.workflow.blocks import (
    fan_in_registry,
    fan_in_workflow,
    image_source,
    make_catalog,
)

import vision_workflow_builder.workflow.blocks.stitch as stitch_module
from vision_workflow_builder.workflow.blocks import Slice, Stitch
from vision_workflow_builder.workflow.blocks.stitch import StitchParams, dropped_pieces
from vision_workflow_builder.workflow.executor import execute
from vision_workflow_builder.workflow.geometry import Box, cut_sides, map_box, resize_step
from vision_workflow_builder.workflow.ports import (
    Detection,
    DetectionsValue,
    ImageRef,
    ImageValue,
    SubImage,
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


def in_tile(tile: SubImage, box: tuple[float, float, float, float], score: float = 0.9) -> Detection:
    """Build the detection of an object (original coordinates) found in one tile, in the tile's frame."""
    return Detection(
        box=tile.transform.box_from_original(Box(*box)), class_id="car", score=score, transform=tile.transform
    )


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


def test_confident_piece_is_not_replaced_by_a_weaker_covering_box() -> None:
    """A 0.95 piece at an inner tile edge stays against a 0.05 full-image box, unless the ratio is 0."""
    tiles = slice_tiles(tile_size=50, overlap_ratio=0.5)
    piece = in_tile(tiles.items[1], (60, 10, 75, 20), 0.95)
    covering = Detection(box=Box(50, 5, 90, 40), class_id="car", score=0.05)
    both = DetectionsValue(items=(piece, covering))
    assert len(stitched(both, tiles)) == 2
    assert stitched(both, tiles, cut_score_ratio=0.0) == [((50.0, 5.0, 90.0, 40.0), "car")]
    assert stitched(both, tiles, cut_score_ratio=0.05) == [((50.0, 5.0, 90.0, 40.0), "car")]
    stronger = covering.model_copy(update={"score": 0.95})
    assert stitched(DetectionsValue(items=(piece, stronger)), tiles) == [((50.0, 5.0, 90.0, 40.0), "car")]


def test_a_box_that_only_contains_the_piece_does_not_replace_it() -> None:
    """A small object inside a larger one, next to a tile edge, stays: the larger box stops at the side."""
    tiles = slice_tiles(tile_size=50, overlap_ratio=0.5)
    inside = in_tile(tiles.items[1], (65, 10, 75, 20))
    outer = in_tile(tiles.items[1], (50, 0, 75, 40))
    assert len(stitched(DetectionsValue(items=(inside, outer)), tiles)) == 2


def test_cut_rule_follows_the_tile_when_the_detector_appends_its_own_steps() -> None:
    """A detection whose chain starts with the tile's chain (a resize after it) still finds its tile."""
    objects: list[Object] = [((30, 5, 60, 25), "car")]
    tiles = slice_tiles(tile_size=50, overlap_ratio=0.5)
    resize = resize_step(50, 50, 100, 100)
    items = tuple(
        item.model_copy(update={"box": map_box(resize, item.box), "transform": item.transform.then(resize)})
        for item in fake_detect(tiles, objects).items
    )
    assert len(items) > 1
    assert stitched(DetectionsValue(items=items), tiles) == [((30.0, 5.0, 60.0, 25.0), "car")]


def test_the_longest_matching_tile_chain_wins() -> None:
    """The full-image tile (an empty chain) is a prefix of every chain but never hides the real tile."""
    tiles = slice_tiles(tile_size=50, overlap_ratio=0.5, include_full_image=True)
    piece = in_tile(tiles.items[1], (60, 10, 75, 20), 0.95)
    covering = Detection(box=Box(50, 5, 90, 40), class_id="car", score=0.5)
    assert len(stitched(DetectionsValue(items=(piece, covering)), tiles)) == 2


def random_scene(count: int, seed: int) -> tuple[TilesValue, tuple[Detection, ...]]:
    """Slice a large image and scatter random detections (and a few huge ones) over its tiles."""
    rng = random.Random(seed)
    image = ImageValue(image=ImageRef(content_hash="big", width=1280, height=960))
    out = SLICE.run({"image": image}, SLICE.parse_params({"tile_size": 128, "overlap_ratio": 0.2}), CONTEXT)
    tiles = out["tiles"]
    assert isinstance(tiles, TilesValue)
    found: list[Detection] = []
    for number in range(count):
        tile = tiles.items[number % len(tiles.items)]
        x, y = rng.uniform(0, 100), rng.uniform(0, 100)
        side = rng.uniform(60, 400) if number % 97 == 0 else rng.uniform(4, 40)
        local = Box(x, y, min(x + side, 128.0), min(y + side * rng.uniform(0.3, 1), 128.0))
        found.append(
            Detection(
                box=local,
                class_id=rng.choice("ab"),
                score=round(rng.random(), 1),
                transform=tile.transform,
            )
        )
    return tiles, tuple(found)


def brute_force_dropped(items: tuple[Detection, ...], tiles: TilesValue, params: StitchParams) -> set[int]:
    """Reference cut rule with ``Box`` methods and every pair compared."""
    boxes = [map_box(item.transform.to_original(), item.box) for item in items]
    tile_of = {
        tile.transform: map_box(tile.transform.to_original(), Box(0, 0, 128, 128)) for tile in tiles.items
    }
    width, height = max(t.x1 for t in tile_of.values()), max(t.y1 for t in tile_of.values())
    dropped: set[int] = set()
    for index, item in enumerate(items):
        if item.transform not in tile_of:
            continue
        tile = tile_of[item.transform]
        left, top, right, bottom = cut_sides(boxes[index], tile, width, height)
        for other, rival in enumerate(items):
            beyond = (
                (left and boxes[other].x0 < tile.x0)
                or (top and boxes[other].y0 < tile.y0)
                or (right and boxes[other].x1 > tile.x1)
                or (bottom and boxes[other].y1 > tile.y1)
            )
            if (
                other != index
                and beyond
                and (params.class_agnostic or rival.class_id == item.class_id)
                and rival.score >= item.score * params.cut_score_ratio
                and boxes[other].area > boxes[index].area
                and boxes[index].intersection_over_smaller(boxes[other]) >= params.cut_overlap
            ):
                dropped.add(index)
                break
    return dropped


@pytest.mark.parametrize("params", [StitchParams(), StitchParams(class_agnostic=True, cut_score_ratio=0.5)])
def test_cut_rule_matches_brute_force_and_does_not_compare_every_pair(
    params: StitchParams, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Random scenes give the brute-force result; 3,500 boxes need a small share of the n^2 comparisons."""
    tiles, small = random_scene(400, seed=3)
    assert dropped_pieces(
        small, [map_box(d.transform.to_original(), d.box) for d in small], tiles, params
    ) == (brute_force_dropped(small, tiles, params))
    tiles, items = random_scene(3500, seed=5)
    boxes = [map_box(item.transform.to_original(), item.box) for item in items]
    comparisons = 0
    real = stitch_module.replaces

    def counting(*args: object) -> bool:
        nonlocal comparisons
        comparisons += 1
        return real(*args)  # type: ignore[arg-type]

    monkeypatch.setattr(stitch_module, "replaces", counting)
    dropped_pieces(items, boxes, tiles, params)
    assert comparisons < 50 * len(items)


def test_boxes_much_larger_than_the_typical_one_are_still_compared() -> None:
    """A tile-sized piece and a full-image rival among tiny boxes (outside the grid) still match."""
    tiles, _ = random_scene(1, seed=1)
    tiny = tuple(
        in_tile(tiles.items[number % len(tiles.items)], (10, 10, 11, 11), 0.9) for number in range(200)
    )
    piece = in_tile(tiles.items[1], (102.4, 0, 230.4, 128), 0.5)
    rival = Detection(box=Box(0, 0, 1280, 960), class_id="car", score=0.6)
    items = (*tiny, piece, rival)
    boxes = [map_box(item.transform.to_original(), item.box) for item in items]
    params = StitchParams()
    assert dropped_pieces(items, boxes, tiles, params) == brute_force_dropped(items, tiles, params)
    assert 200 in dropped_pieces(items, boxes, tiles, params)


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
    "params",
    [
        {"iou_threshold": 1.5},
        {"cut_overlap": 0},
        {"cut_overlap": 1.1},
        {"cut_score_ratio": -0.1},
        {"cut_score_ratio": 1.1},
        {"x": 1},
    ],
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


def test_region_ids_are_unique_after_stitch_even_when_every_tile_numbers_det_0() -> None:
    """Tile-local ids (``det-0`` in each tile) are renumbered, so Attach labels cannot mix regions up."""
    tiles = slice_tiles(tile_size=50, overlap_ratio=0.0)
    items = tuple(
        in_tile(tile, box).model_copy(update={"region_id": "det-0"})
        for tile, box in zip(tiles.items, [(5, 5, 15, 15), (60, 10, 70, 20)], strict=False)
    )
    out = STITCH.run({"detections": DetectionsValue(items=items)}, STITCH.parse_params({}), CONTEXT)[
        "detections"
    ]  # type: ignore[arg-type]
    assert isinstance(out, DetectionsValue)
    ids = [item.region_id for item in out.items]
    assert len(ids) == 2 and len(set(ids)) == 2 and "det-0" not in ids
