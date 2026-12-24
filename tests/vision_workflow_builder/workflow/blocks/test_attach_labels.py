"""Tests for the Attach labels block and the Detect, Crop, Classify, Attach labels cascade."""

import pytest
from tests.fixtures.workflow.blocks import (
    Condition,
    FakeClassify,
    FakeDetect,
    ImageInput,
    edge,
    image_source,
    make_catalog,
    model_versions,
    node,
)
from tests.fixtures.workflow.detections import CONTEXT, det, value

from vision_workflow_builder.workflow.blocks import builtin_registry
from vision_workflow_builder.workflow.blocks.attach_labels import AttachLabels
from vision_workflow_builder.workflow.blocks.region_ids import AUTO_NAMESPACE, assign_region_ids
from vision_workflow_builder.workflow.executor import NodeStatus, execute
from vision_workflow_builder.workflow.geometry import IDENTITY_CHAIN, Box, crop_step, tile_grid
from vision_workflow_builder.workflow.graph import Workflow
from vision_workflow_builder.workflow.ports import (
    Classification,
    ClassificationsValue,
    ClassScore,
    Detection,
    DetectionsValue,
)

BLOCK = AttachLabels()


def label(region: str | None, *scores: tuple[str, float]) -> Classification:
    """Build a classification."""
    return Classification(region_id=region, top_k=tuple(ClassScore(class_id=c, score=s) for c, s in scores))


def attach(
    regions: DetectionsValue, *items: Classification, **params: object
) -> tuple[tuple[str | None, tuple[str, ...]], ...]:
    """Run the block and list (region id, attached class ids)."""
    out = BLOCK.run(
        {"detections": regions, "classifications": ClassificationsValue(items=items)},
        BLOCK.parse_params(params),
        CONTEXT,
    )["detections"]
    assert isinstance(out, DetectionsValue)
    return tuple(
        (
            None if (item.region_id or "").startswith("r-") else item.region_id,
            tuple(s.class_id for s in item.labels),
        )
        for item in out.items
    )


REGIONS = value(det(region="a"), det(region="b"), det(region=None))


@pytest.mark.parametrize(
    ("items", "params", "expected"),
    [
        ((label("a", ("x", 0.9), ("y", 0.1)),), {}, (("a", ("x",)), ("b", ()), (None, ()))),
        ((label("a", ("x", 0.9), ("y", 0.1)),), {"top_k": 2}, (("a", ("x", "y")), ("b", ()), (None, ()))),
        (
            (label("a", ("x", 0.9), ("y", 0.4)),),
            {"top_k": 2, "min_score": 0.5},
            (("a", ("x",)), ("b", ()), (None, ())),
        ),
        ((label("a", ("x", 0.3)),), {"min_score": 0.5}, (("a", ()), ("b", ()), (None, ()))),
        ((label("a"), label("b", ("z", 0.7))), {}, (("a", ()), ("b", ("z",)), (None, ()))),
        ((label("a", ("x", 0.9)), label("a", ("y", 0.9))), {}, (("a", ("x",)), ("b", ()), (None, ()))),
        ((label(None, ("x", 0.9)), label("nope", ("x", 0.9))), {}, (("a", ()), ("b", ()), (None, ()))),
        ((), {}, (("a", ()), ("b", ()), (None, ()))),
        ((label("a", ("x", 0.2), ("y", 0.9)),), {}, (("a", ("y",)), ("b", ()), (None, ()))),
        (
            (label("a", ("x", 0.3), ("y", 0.9), ("z", 0.6)),),
            {"top_k": 2},
            (("a", ("y", "z")), ("b", ()), (None, ())),
        ),
        ((label("a"), label("a", ("x", 0.9))), {}, (("a", ("x",)), ("b", ()), (None, ()))),
        (
            (label("a", ("x", 0.3)), label("a", ("y", 0.9))),
            {"min_score": 0.5},
            (("a", ("y",)), ("b", ()), (None, ())),
        ),
    ],
)
def test_labels_go_to_the_region_they_name_and_the_rest_pass_through(
    items: tuple[Classification, ...], params: dict[str, object], expected: object
) -> None:
    """Best classes above the threshold are attached; regions without one pass through unchanged."""
    assert attach(REGIONS, *items, **params) == expected


def test_regions_sharing_an_id_or_lacking_one_are_labelled_one_by_one() -> None:
    """Labels land on exactly the region a classification names, even when ids were missing or shared."""
    first, second = det((0, 0, 10, 10)), det((50, 0, 60, 10))
    ids = [r.region_id for r in assign_region_ids((first, second), AUTO_NAMESPACE)]
    out = BLOCK.run(
        {
            "detections": value(
                first, second, det((0, 20, 10, 30), region="d"), det((0, 40, 10, 50), region="d")
            ),
            "classifications": ClassificationsValue(items=(label(ids[1], ("x", 0.9)),)),
        },
        BLOCK.parse_params({}),
        CONTEXT,
    )["detections"]
    assert isinstance(out, DetectionsValue)
    assert [bool(item.labels) for item in out.items] == [False, True, False, False]
    assert len({item.region_id for item in out.items}) == 4
    assert out.items[1].region_id == ids[1]


def test_a_region_without_a_usable_classification_keeps_its_own_labels() -> None:
    """Regions that already carry labels (e.g. from an earlier Attach labels) are not wiped."""
    own = (ClassScore(class_id="old", score=0.8),)
    regions = value(det(region="a").model_copy(update={"labels": own}), det(region="b"))
    out = BLOCK.run(
        {"detections": regions, "classifications": ClassificationsValue(items=(label("b", ("x", 0.9)),))},
        BLOCK.parse_params({}),
        CONTEXT,
    )["detections"]
    assert isinstance(out, DetectionsValue)
    assert [item.labels for item in out.items] == [own, (ClassScore(class_id="x", score=0.9),)]


def test_a_skipped_classification_branch_passes_the_regions_through() -> None:
    """A gate-skipped classify branch is an empty value: regions come out unchanged, not skipped."""
    out = BLOCK.run(
        {"detections": REGIONS, "classifications": ClassificationsValue(skipped_by="gate")},
        BLOCK.parse_params({}),
        CONTEXT,
    )["detections"]
    assert isinstance(out, DetectionsValue)
    assert out.items[:2] == REGIONS.items[:2] and out.skipped_by is None
    assert out.items[2] == REGIONS.items[2].model_copy(update={"region_id": out.items[2].region_id})


def test_skipped_regions_stay_skipped_with_their_gate() -> None:
    """With no regions to pass through the output is the empty value, marked by the same gate."""
    out = BLOCK.run(
        {"detections": DetectionsValue(skipped_by="gate"), "classifications": ClassificationsValue()},
        BLOCK.parse_params({}),
        CONTEXT,
    )["detections"]
    assert out == DetectionsValue(skipped_by="gate")


def test_regions_are_reprojected_to_the_original_image() -> None:
    """Boxes of a tile frame come out in full-image coordinates with the labels attached."""
    tile = Detection(
        box=Box(1, 2, 3, 4), class_id="car", region_id="a", transform=IDENTITY_CHAIN.then(crop_step(10, 20))
    )
    out = BLOCK.run(
        {
            "detections": DetectionsValue(items=(tile,)),
            "classifications": ClassificationsValue(items=(label("a", ("x", 1.0)),)),
        },
        BLOCK.parse_params({}),
        CONTEXT,
    )["detections"]
    assert isinstance(out, DetectionsValue)
    assert out.items[0].box == Box(11, 22, 13, 24)
    assert out.items[0].transform == IDENTITY_CHAIN
    assert out.items[0].class_id == "car"


@pytest.mark.parametrize("params", [{"top_k": 0}, {"min_score": 1.5}, {"min_score": -0.1}, {"other": 1}])
def test_invalid_parameters_are_refused(params: dict[str, object]) -> None:
    """Out-of-range or unknown parameters are refused."""
    with pytest.raises(ValueError):
        BLOCK.parse_params(params)  # type: ignore[arg-type]


def cascade(gated: bool) -> Workflow:
    """Build Input -> Slice -> Detect -> Crop -> Classify -> Attach labels, optionally gating Classify."""
    nodes = [
        node("in", "image_input@1"),
        node("slice", "slice@1", {"tile_size": 640}),
        node("det", "fake_detect@1", {"box": [10, 10, 50, 30]}, class_set=("vehicle",)),
        node("crop", "crop@1", {"pad_ratio": 0.0, "pad_pixels": 5, "square": True}),
        node("cls", "fake_classify@1", class_set=("car", "truck")),
        node("att", "attach_labels@1"),
    ]
    edges = [
        edge("e1", "in.image", "slice.image"),
        edge("e2", "slice.tiles", "det.tiles"),
        edge("e3", "in.image", "crop.image"),
        edge("e4", "det.detections", "crop.detections"),
        edge("e5", "crop.crops", "cls.crops"),
        edge("e6", "det.detections", "att.detections"),
        edge("e7", "cls.classifications", "att.classifications"),
    ]
    if gated:
        nodes.append(node("gate", "condition@1", {"classes": ["vehicle"], "min_count": 99}))
        edges += [edge("e8", "det.detections", "gate.detections"), edge("e9", "gate.signal", "cls.when")]
    return Workflow(nodes=tuple(nodes), edges=tuple(edges))


def run_cascade(gated: bool) -> dict[str, object]:
    """Execute the cascade on a 1000x700 image and return its outputs."""
    registry = builtin_registry()
    for block in (ImageInput(), FakeDetect(), FakeClassify(), Condition()):
        registry.register(block)
    workflow = cascade(gated)
    result = execute(
        workflow,
        registry,
        make_catalog(),
        {"in": image_source()},
        model_versions=model_versions(workflow),
    )
    return {"outputs": result.outputs, "trace": {entry.node_id: entry.status for entry in result.trace}}


def test_detect_crop_classify_attach_gives_both_labels_in_full_image_coordinates() -> None:
    """Every tile detection ends up in original coordinates with its first and second stage class."""
    outputs = run_cascade(False)["outputs"]
    regions = outputs["att"]["detections"]  # type: ignore[index]
    tiles = tile_grid(1000, 700, 640, 640, 0.2)
    assert len(regions.items) == len(tiles) > 1
    for tile, region in zip(tiles, regions.items, strict=True):
        assert region.class_id == "vehicle"
        assert [score.class_id for score in region.labels] == ["car"]
        assert region.box == Box(tile.x0 + 10, tile.y0 + 10, tile.x0 + 50, tile.y0 + 30)
        assert region.transform == IDENTITY_CHAIN
    crops = outputs["crop"]["crops"]  # type: ignore[index]
    assert [crop.source_region_id for crop in crops.items] == [region.region_id for region in regions.items]
    assert all(crop.image.width == crop.image.height for crop in crops.items)


def test_a_gated_classification_leaves_the_regions_unlabelled_but_present() -> None:
    """When the gate skips Classify, Attach labels still outputs every region, without labels."""
    result = run_cascade(True)
    assert result["trace"]["cls"] is NodeStatus.SKIPPED  # type: ignore[index]
    regions = result["outputs"]["att"]["detections"]  # type: ignore[index]
    assert len(regions.items) > 1 and all(region.labels == () for region in regions.items)
    assert regions.skipped_by is None
