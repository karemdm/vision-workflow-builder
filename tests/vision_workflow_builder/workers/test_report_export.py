"""Tests for vision_workflow_builder.workers.report_export."""

import csv
import io
import json
from pathlib import Path
from typing import Any

import pytest
from PIL import Image
from tests.fixtures.workers.photos import write_oriented_jpeg
from tests.fixtures.workflow.blocks import (
    FakeClassify,
    FakeDetect,
    FakeSegment,
    edge,
    image_source,
    make_catalog,
    model_versions,
    node,
)

from vision_workflow_builder.workers.report_export import (
    CSV_COLUMNS,
    class_color,
    class_name,
    csv_rows,
    draw_overlay,
    export_report,
    find_report,
    mask_image,
    region_summary,
    report_csv,
)
from vision_workflow_builder.workflow.blocks import builtin_registry
from vision_workflow_builder.workflow.executor import ExecutionResult, execute
from vision_workflow_builder.workflow.graph import Workflow
from vision_workflow_builder.workflow.ports import RleMask

WIDTH, HEIGHT = 120, 80


def cascade(gated: bool, segment: bool = False, output: bool = True) -> Workflow:
    """Input -> Detect -> Crop -> Classify -> Attach labels -> Output (gate on Classify when ``gated``)."""
    nodes = [
        node("in", "input@1"),
        node("slice", "slice@1", {"tile_size": 640}),
        node("det", "fake_detect@1", {"box": [10, 10, 50, 30]}, class_set=("vehicle",)),
        node("crop", "crop@1", {"pad_ratio": 0.0}),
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
    if output:
        nodes.append(node("out", "output@1"))
        edges += [edge("e8", "in.image", "out.image"), edge("e9", "att.detections", "out.detections")]
    if segment:
        nodes.append(node("seg", "fake_segment@1", class_set=("person",)))
        edges += [edge("s1", "in.image", "seg.image"), edge("s2", "seg.instances", "out.instances")]
    if gated:
        nodes.append(node("gate", "condition@1", {"classes": ["vehicle"], "min_count": 99}))
        edges += [edge("g1", "det.detections", "gate.detections"), edge("g2", "gate.signal", "cls.when")]
    return Workflow(nodes=tuple(nodes), edges=tuple(edges))


def run_cascade(workflow: Workflow) -> ExecutionResult:
    """Execute a workflow on a 120x80 image."""
    registry = builtin_registry()
    for block in (FakeDetect(), FakeClassify(), FakeSegment()):
        registry.register(block)
    return execute(
        workflow,
        registry,
        make_catalog(),
        {"in": image_source(WIDTH, HEIGHT)},
        model_versions=model_versions(workflow),
    )


def make_item(folder: Path) -> dict[str, str]:
    """Write the 120x80 image the run was made on."""
    path = folder / "photo.png"
    Image.new("RGB", (WIDTH, HEIGHT), (20, 20, 20)).save(path)
    return {"item_id": "item1", "content_hash": "item-1", "path": str(path)}


def test_a_cascade_writes_the_report_json_csv_and_an_overlay_the_size_of_the_image(tmp_path: Path) -> None:
    """The three files exist; JSON and CSV carry one region with both stages' classes."""
    results = tmp_path / "results"
    names = export_report(results, make_item(tmp_path), run_cascade(cascade(False)), make_catalog())
    assert names == {"json": "item1.report.json", "csv": "item1.report.csv", "overlay": "item1.overlay.png"}
    assert sorted(path.name for path in results.iterdir()) == sorted(names.values())
    with Image.open(results / names["overlay"]) as overlay:
        assert overlay.size == (WIDTH, HEIGHT)
        assert overlay.convert("RGB").getpixel((10, 10)) != (20, 20, 20)  # the box outline is drawn
    document = json.loads((results / names["json"]).read_text(encoding="utf-8"))
    assert document["version"] == 1 and document["item_id"] == "item1" and document["node"] == "out"
    assert document["image"] == {"content_hash": "item-1", "width": WIDTH, "height": HEIGHT}
    (region,) = document["regions"]
    assert region["box"] == [10, 10, 50, 30] and region["class_name"] == "Vehicle" and region["mask"] is None
    assert region["labels"] == [{"class_id": "car", "class_name": "Car", "score": 0.8}]
    assert document["skipped_by"] is None and document["skipped_inputs"] == [] == document["skipped_nodes"]
    raw = (results / names["csv"]).read_bytes()
    assert raw.startswith(b"\xef\xbb\xbf")
    (row,) = list(csv.DictReader(io.StringIO(raw.decode("utf-8-sig"))))
    assert (
        row["class_name"] == "Vehicle"
        and json.loads(row["labels"]) == [{"class_name": "Car", "score": 0.8}]
        and row["x1"] == "50.0"
    )
    assert (row["source"], row["score"], row["mask_area"], row["track_id"]) == (
        "detections",
        "0.9000",
        "",
        "",
    )
    assert (row["source_node"], row["source_block"]) == ("att", "attach_labels@1")
    assert (region["source_node"], region["source_block"]) == ("att", "attach_labels@1")


def test_the_overlay_has_the_oriented_size_of_the_image(tmp_path: Path) -> None:
    """A photo stored 120 x 80 with EXIF orientation 6 gets an 80 x 120 overlay."""
    item = {**make_item(tmp_path), "path": str(write_oriented_jpeg(tmp_path / "p.jpg", (WIDTH, HEIGHT), 6))}
    names = export_report(tmp_path / "results", item, run_cascade(cascade(False)), make_catalog())
    with Image.open(tmp_path / "results" / names["overlay"]) as overlay:
        assert overlay.size == (HEIGHT, WIDTH)


def test_skipped_nodes_are_reported_by_their_gate(tmp_path: Path) -> None:
    """A node skipped by a gate is listed as ``skipped by <gate>`` in the report JSON."""
    results = tmp_path / "results"
    export_report(results, make_item(tmp_path), run_cascade(cascade(True)), make_catalog())
    document = json.loads((results / "item1.report.json").read_text(encoding="utf-8"))
    assert document["skipped_nodes"] == [{"node": "cls", "block": "fake_classify@1", "gate": "gate"}]
    assert [region["labels"] for region in document["regions"]] == [[]]


def test_masks_are_exported_painted_and_counted(tmp_path: Path) -> None:
    """A mask is RLE over the full image in the JSON, an area in the CSV, a tint on the overlay."""
    results = tmp_path / "results"
    export_report(results, make_item(tmp_path), run_cascade(cascade(False, segment=True)), make_catalog())
    document = json.loads((results / "item1.report.json").read_text(encoding="utf-8"))
    mask = next(region["mask"] for region in document["regions"] if region["source"] == "instances")
    assert (mask["width"], mask["height"]) == (WIDTH, HEIGHT)
    rle = RleMask(width=WIDTH, height=HEIGHT, counts=tuple(mask["counts"]))
    assert rle.area == 4 and rle.to_rows()[0][:3] == [True, True, False]
    rows = list(csv.DictReader(io.StringIO((results / "item1.report.csv").read_text(encoding="utf-8-sig"))))
    assert [row["mask_area"] for row in rows] == ["", "4"] and rows[1]["class_name"] == "Person"
    with Image.open(results / "item1.overlay.png") as overlay:
        assert overlay.convert("RGB").getpixel((1, 1)) != (20, 20, 20)


def test_a_workflow_without_output_writes_nothing(tmp_path: Path) -> None:
    """No Output block, no files."""
    results = tmp_path / "results"
    result = run_cascade(cascade(False, output=False))
    assert find_report(result) is None
    assert export_report(results, make_item(tmp_path), result, make_catalog()) == {}
    assert not results.exists()


def test_an_output_skipped_by_its_gate_exports_the_gate_and_a_plain_overlay(tmp_path: Path) -> None:
    """An Output skipped by its own gate gives an empty report that names the gate."""
    workflow = cascade(True)
    workflow = Workflow(nodes=workflow.nodes, edges=(*workflow.edges, edge("g3", "gate.signal", "out.when")))
    results = tmp_path / "results"
    export_report(results, make_item(tmp_path), run_cascade(workflow), make_catalog())
    document = json.loads((results / "item1.report.json").read_text(encoding="utf-8"))
    assert document["skipped_by"] == "gate" and document["regions"] == [] and document["image"] is None
    with Image.open(results / "item1.overlay.png") as overlay:
        assert overlay.convert("RGB").getcolors() == [(WIDTH * HEIGHT, (20, 20, 20))]


def test_unknown_classes_keep_their_id_and_the_csv_is_header_only_without_regions() -> None:
    """A class missing from the catalog is named by its id; an empty report is a header-only CSV."""
    assert class_name(make_catalog(), "car") == "Car" and class_name(make_catalog(), "zzz") == "zzz"
    assert report_csv([]).splitlines() == [
        "region_id,source,source_node,source_block,class_id,class_name,score,x0,y0,x1,y1,track_id,labels,mask_area"
    ]


def test_helpers_pick_stable_colours_and_decode_masks() -> None:
    """Colours depend only on the class; a stored mask decodes to 255 for foreground."""
    assert class_color("car") == class_color("car")
    image = mask_image({"width": 2, "height": 1, "counts": [1, 1]})
    assert list(image.tobytes()) == [0, 255]


@pytest.mark.parametrize("size", [(WIDTH, HEIGHT), (WIDTH + 5, HEIGHT)])
def test_a_mask_of_another_size_is_not_painted(size: tuple[int, int]) -> None:
    """Only masks over the whole canvas are painted; the rest of the overlay still draws."""
    region: dict[str, Any] = {
        "class_id": "car",
        "class_name": "Car",
        "score": 0.5,
        "box": [5, 5, 20, 20],
        "labels": [],
        "mask": {"width": size[0], "height": size[1], "counts": [0, size[0] * size[1]]},
    }
    with Image.new("RGB", (WIDTH, HEIGHT), (0, 0, 0)) as canvas:
        painted = draw_overlay(canvas, [region])
    assert painted.size == (WIDTH, HEIGHT)
    assert (painted.getpixel((60, 60)) != (0, 0, 0)) == (size == (WIDTH, HEIGHT))


@pytest.mark.parametrize(
    "box",
    [(10.2, 10, 10.8, 20), (99.5, 10, 100, 20), (10, 10, 20, 10.4), (30, 30, 30, 30)],
    ids=["narrow", "right edge", "short", "empty"],
)
def test_a_box_smaller_than_a_pixel_is_drawn_without_failing(box: tuple[float, float, float, float]) -> None:
    """Corners are rounded outwards, so a sliver is at least one pixel and Pillow never raises."""
    region: dict[str, Any] = {"class_id": "car", "class_name": "Car", "score": 0.5, "box": box, "labels": []}
    with Image.new("RGB", (WIDTH, HEIGHT), (0, 0, 0)) as canvas:
        painted = draw_overlay(canvas, [region])
    assert painted.getpixel((int(box[0]), int(box[1]) + 1)) == class_color("car")


@pytest.mark.parametrize(("source", "boxed"), [("semantic_mask", False), ("detections", True)])
def test_semantic_mask_rows_are_drawn_without_a_box(source: str, boxed: bool) -> None:
    """A class of a semantic mask is its tinted pixels and caption; other rows keep their box."""
    region: dict[str, Any] = {
        "source": source,
        "class_id": "road",
        "class_name": "Road",
        "score": 0.5,
        "box": [10, 20, 90, 70],
        "labels": [],
    }
    with Image.new("RGB", (WIDTH, HEIGHT), (0, 0, 0)) as canvas:
        painted = draw_overlay(canvas, [region])
    assert (painted.getpixel((89, 50)) == class_color("road")) == boxed


def csv_region(**changes: Any) -> dict[str, Any]:
    """Build one region row for the CSV tests."""
    region: dict[str, Any] = {
        "region_id": "r1",
        "source": "detect",
        "class_id": "car",
        "class_name": "Car",
        "score": 0.5,
        "box": [1, 2, 3, 4],
        "labels": [],
    }
    return region | changes


@pytest.mark.parametrize(
    ("name", "expected"),
    [
        ("=SUM(A1)", "'=SUM(A1)"),
        ("+1", "'+1"),
        ("-1", "'-1"),
        ("@cmd", "'@cmd"),
        ("\tx", "'\tx"),
        ("\rx", "'\rx"),
        ("a,b", "a,b"),
        ('say "hi"', 'say "hi"'),
        ("two\nlines", "two\nlines"),
        ("a:b;c", "a:b;c"),
    ],
)
def test_text_cells_are_defused_against_formulas_and_special_characters_round_trip(
    name: str, expected: str
) -> None:
    """A leading = + - @ tab or CR gets a quote; other special characters survive the csv module."""
    rows = list(csv.DictReader(io.StringIO(report_csv([csv_region(class_name=name)]), newline="")))
    assert rows[0]["class_name"] == expected


def test_labels_are_a_json_cell_that_keeps_names_with_separators_apart() -> None:
    """Names holding ':' and ';' decode exactly; the cell starts with '[' so it is never a formula."""
    labels = [
        {"class_id": "a", "class_name": "a:0.5;b", "score": 0.5},
        {"class_id": "b", "class_name": "=x", "score": 0.12345},
    ]
    row = next(csv.DictReader(io.StringIO(report_csv([csv_region(labels=labels)]), newline="")))
    assert json.loads(row["labels"]) == [
        {"class_name": "a:0.5;b", "score": 0.5},
        {"class_name": "=x", "score": 0.1235},
    ]


def test_csv_rows_match_the_columns_and_are_the_lines_of_the_csv() -> None:
    """Every row has one cell per column and ``report_csv`` is the header plus those rows."""
    regions = [csv_region(class_name="=x"), csv_region(region_id="r2", mask={"counts": [3, 2, 1]})]
    rows = csv_rows(regions)
    assert all(len(row) == len(CSV_COLUMNS) for row in rows)
    assert rows[0][CSV_COLUMNS.index("class_name")] == "'=x" and rows[1][-1] == 2
    assert list(csv.reader(io.StringIO(report_csv(regions)))) == [
        list(CSV_COLUMNS),
        *[[str(cell) for cell in row] for row in rows],
    ]


def test_region_summary_counts_the_report_rows_per_class_and_is_empty_without_output() -> None:
    """The cascade has one vehicle region; a workflow without an Output block has none."""
    assert region_summary(run_cascade(cascade(False))) == (1, {"vehicle": 1})
    assert region_summary(run_cascade(cascade(False, output=False))) == (0, {})
