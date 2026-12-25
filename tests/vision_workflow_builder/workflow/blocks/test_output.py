"""Tests for the Output block and the Detect, Crop, Classify, Attach labels, Output cascade."""

from typing import Any

import pytest
from tests.fixtures.workflow.blocks import (
    Condition,
    FakeClassify,
    FakeDetect,
    edge,
    image_source,
    make_catalog,
    model_versions,
    node,
)
from tests.fixtures.workflow.detections import CONTEXT, det

from vision_workflow_builder.workflow.blocks import builtin_registry
from vision_workflow_builder.workflow.blocks.output import Output
from vision_workflow_builder.workflow.executor import ExecutionResult, execute
from vision_workflow_builder.workflow.freezing import thaw
from vision_workflow_builder.workflow.geometry import IDENTITY_CHAIN, crop_step, tile_grid
from vision_workflow_builder.workflow.graph import Workflow
from vision_workflow_builder.workflow.ports import (
    ClassScore,
    DetectionsValue,
    ImageRef,
    ImageValue,
    Instance,
    InstancesValue,
    ReportSkip,
    ReportValue,
    RleMask,
)

BLOCK = Output()
IMAGE = ImageValue(image=ImageRef(content_hash="h", width=100, height=60))


def report_of(image: ImageValue = IMAGE, **inputs: Any) -> ReportValue:
    """Run the block (default parameters unless ``params`` is given) and return its report."""
    params = inputs.pop("params", {})
    out = BLOCK.run({"image": image, **inputs}, BLOCK.parse_params(params), CONTEXT)
    report = out["report"]
    assert isinstance(report, ReportValue)
    return report


def rows_of(report: ReportValue) -> list[dict[str, Any]]:
    """Return the rows as plain dicts."""
    return [thaw(row) for row in report.rows]


def test_rows_are_in_original_coordinates_with_labels_scores_and_ids() -> None:
    """A tile detection comes out on the full image, clipped, with its labels; a far one is dropped."""
    tile = det((90, 50, 120, 70), "car", 0.7, region="a").model_copy(
        update={
            "transform": IDENTITY_CHAIN.then(crop_step(-10, -5)),
            "labels": (ClassScore(class_id="bus", score=0.6),),
            "track_id": 4,
        }
    )
    report = report_of(detections=DetectionsValue(items=(tile, det((500, 500, 510, 510), region="far"))))
    assert report.image == IMAGE.image and report.skipped == ()
    assert rows_of(report) == [
        {
            "region_id": "a",
            "source": "detections",
            "class_id": "car",
            "score": 0.7,
            "box": [80.0, 45.0, 100.0, 60.0],
            "track_id": 4,
            "labels": [{"class_id": "bus", "score": 0.6}],
            "mask": None,
        }
    ]


def test_instance_masks_are_reprojected_and_one_region_makes_one_row() -> None:
    """A region in both inputs is one row carrying its mask over the whole original image."""
    inside = det((0, 0, 2, 2), "car", 0.9, region="a").model_copy(
        update={"transform": IDENTITY_CHAIN.then(crop_step(1, 1))}
    )
    mask = RleMask.from_rows([[False] * 4 for _ in range(2)] + [[False, True, True, False]] * 2)
    only_instance = det((0, 0, 2, 2), "bus", 0.5, region="s")
    report = report_of(
        detections=DetectionsValue(items=(inside,)),
        instances=InstancesValue(
            items=(
                Instance(detection=inside, mask=mask),
                Instance(detection=only_instance, mask=RleMask.from_rows([[True, True], [True, True]])),
            )
        ),
    )
    rows = rows_of(report)
    assert [(row["region_id"], row["source"]) for row in rows] == [("a", "detections"), ("s", "instances")]
    first = RleMask.model_validate(rows[0]["mask"])
    assert (first.width, first.height) == (100, 60)
    assert {(x, y) for y, line in enumerate(first.to_rows()) for x, on in enumerate(line) if on} == {
        (2, 3),
        (3, 3),
        (2, 4),
        (3, 4),
    }
    second = RleMask.model_validate(rows[1]["mask"])
    assert second.area == 4 and second.to_rows()[1][:3] == [True, True, False]


def test_masks_map_back_to_the_original_frame() -> None:
    """A mask drawn in a tile frame lands at the tile's place in the original image."""
    tile = IDENTITY_CHAIN.then(crop_step(40, 30))
    region = det((1, 1, 3, 3), "car", 0.9, region="a").model_copy(update={"transform": tile})
    mask = RleMask.from_rows([[False] * 4, [False, True, True, False], [False, True, True, False]])
    report = report_of(instances=InstancesValue(items=(Instance(detection=region, mask=mask),)))
    row = rows_of(report)[0]
    out = RleMask.model_validate(row["mask"])
    pixels = {(x, y) for y, line in enumerate(out.to_rows()) for x, on in enumerate(line) if on}
    assert pixels == {(x, y) for x in (41, 42) for y in (31, 32)}
    assert row["box"] == [41.0, 31.0, 43.0, 33.0]


def test_include_masks_false_leaves_the_mask_out() -> None:
    """With ``include_masks`` off every mask is ``None``."""
    region = det((0, 0, 2, 2), region="a")
    instance = Instance(detection=region, mask=RleMask.from_rows([[True, True], [True, True]]))
    report = report_of(instances=InstancesValue(items=(instance,)), params={"include_masks": False})
    assert [row["mask"] for row in rows_of(report)] == [None]


def test_skipped_inputs_are_recorded_with_their_gate_and_add_no_rows() -> None:
    """A gate-skipped input is listed as skipped by its gate, never an error."""
    report = report_of(
        detections=DetectionsValue(skipped_by="g1"),
        instances=InstancesValue(skipped_by="g2"),
    )
    assert report.rows == () and report.image == IMAGE.image
    assert report.skipped == (
        ReportSkip(input="detections", gate="g1"),
        ReportSkip(input="instances", gate="g2"),
    )


def test_an_empty_or_skipped_image_gives_an_empty_report() -> None:
    """Without an image there is nothing to place the regions on: no rows, the skip is recorded."""
    report = report_of(ImageValue(skipped_by="g"), detections=DetectionsValue(items=(det(region="a"),)))
    assert report.rows == () and report.image is None
    assert report.skipped == (ReportSkip(input="image", gate="g"),)


def test_no_connected_region_input_gives_no_rows() -> None:
    """Both region inputs are optional."""
    assert report_of().rows == ()


@pytest.mark.parametrize("params", [{"include_masks": "maybe"}, {"other": 1}])
def test_invalid_parameters_are_refused(params: dict[str, object]) -> None:
    """Wrong types and unknown parameters are refused."""
    with pytest.raises(ValueError):
        BLOCK.parse_params(params)  # type: ignore[arg-type]


def cascade(gated: bool) -> Workflow:
    """Input -> Slice -> Detect -> Crop -> Classify -> Attach labels -> Output, optionally gating Classify."""
    nodes = [
        node("in", "input@1"),
        node("slice", "slice@1", {"tile_size": 640}),
        node("det", "fake_detect@1", {"box": [10, 10, 50, 30]}, class_set=("vehicle",)),
        node("crop", "crop@1", {"pad_ratio": 0.0, "pad_pixels": 5, "square": True}),
        node("cls", "fake_classify@1", class_set=("car", "truck")),
        node("att", "attach_labels@1"),
        node("out", "output@1"),
    ]
    edges = [
        edge("e1", "in.image", "slice.image"),
        edge("e2", "slice.tiles", "det.tiles"),
        edge("e3", "in.image", "crop.image"),
        edge("e4", "det.detections", "crop.detections"),
        edge("e5", "crop.crops", "cls.crops"),
        edge("e6", "det.detections", "att.detections"),
        edge("e7", "cls.classifications", "att.classifications"),
        edge("e8", "in.image", "out.image"),
        edge("e9", "att.detections", "out.detections"),
    ]
    if gated:
        nodes.append(node("gate", "condition@1", {"classes": ["vehicle"], "min_count": 99}))
        edges += [edge("g1", "det.detections", "gate.detections"), edge("g2", "gate.signal", "cls.when")]
    return Workflow(nodes=tuple(nodes), edges=tuple(edges))


def run_cascade(gated: bool) -> ExecutionResult:
    """Execute the cascade on a 1000x700 image."""
    registry = builtin_registry()
    for block in (FakeDetect(), FakeClassify(), Condition()):
        registry.register(block)
    workflow = cascade(gated)
    return execute(
        workflow,
        registry,
        make_catalog(),
        {"in": image_source()},
        model_versions=model_versions(workflow),
    )


def test_a_cascade_gives_the_full_image_report_with_a_row_per_region() -> None:
    """Every tile detection is a row on the full image with its first and second stage class."""
    report = run_cascade(False).output("out", "report")
    assert isinstance(report, ReportValue)
    tiles = tile_grid(1000, 700, 640, 640, 0.2)
    rows = rows_of(report)
    assert report.image == ImageRef(content_hash="item-1", width=1000, height=700) and report.skipped == ()
    assert len(rows) == len(tiles) > 1
    for tile, row in zip(tiles, rows, strict=True):
        assert row["class_id"] == "vehicle" and [label["class_id"] for label in row["labels"]] == ["car"]
        assert row["box"] == [tile.x0 + 10, tile.y0 + 10, tile.x0 + 50, tile.y0 + 30]
    assert len({row["region_id"] for row in rows}) == len(rows)


def test_a_gated_classification_is_reported_and_the_regions_stay() -> None:
    """The report still lists the regions, without labels, when a gate skipped the classify branch."""
    result = run_cascade(True)
    report = result.output("out", "report")
    assert isinstance(report, ReportValue)
    assert len(report.rows) > 1 and all(row["labels"] == () for row in report.rows)  # type: ignore[index]
    assert [(e.node_id, e.skipped_by) for e in result.trace if e.skipped_by] == [("cls", "gate")]


def test_an_output_skipped_by_its_own_gate_is_an_empty_report_marked_with_the_gate() -> None:
    """A false gate on Output gives the typed empty report, marked skipped."""
    workflow = cascade(True)
    workflow = Workflow(
        nodes=workflow.nodes,
        edges=(*workflow.edges, edge("g3", "gate.signal", "out.when")),
    )
    registry = builtin_registry()
    for block in (FakeDetect(), FakeClassify(), Condition()):
        registry.register(block)
    result = execute(
        workflow, registry, make_catalog(), {"in": image_source()}, model_versions=model_versions(workflow)
    )
    assert result.output("out", "report") == ReportValue(skipped_by="gate")
