"""Tests for vision_workflow_builder.workers.run_workflow."""

import io
import json
import sys
from pathlib import Path
from typing import Any

import pytest
from PIL import Image
from tests.fixtures.models.onnx_builder import (
    classifier_model,
    detector_model,
    segmenter_model,
    zero_shot_model,
)
from tests.fixtures.workers.photos import write_oriented_jpeg
from tests.fixtures.workflow.blocks import (
    Counter,
    cascade_workflow,
    edge,
    fan_in_registry,
    input_chain_workflow,
    make_registry,
    model_versions,
    node,
)
from tests.vision_workflow_builder.workers.conftest import ACTIVITY_ID, result_of, types_of

from vision_workflow_builder.activities.launcher import write_input
from vision_workflow_builder.activities.protocol import MessageType, WorkerMessage, parse_line
from vision_workflow_builder.activities.settings import INPUT_FILE_NAME
from vision_workflow_builder.workers import run_workflow
from vision_workflow_builder.workers.blocks.classify import OnnxClassify
from vision_workflow_builder.workers.blocks.detect import OnnxDetect
from vision_workflow_builder.workers.blocks.segment_semantic import OnnxSegmentSemantic
from vision_workflow_builder.workers.blocks.zero_shot_detect import OnnxZeroShotDetect
from vision_workflow_builder.workers.emit import CANCEL_FILE_NAME, SPEC_FILE_NAME
from vision_workflow_builder.workers.report_export import SUFFIXES
from vision_workflow_builder.workers.results_index import INDEX_NAME
from vision_workflow_builder.workers.run_workflow import RESULTS_DIR, build_registry, main, run, source_values
from vision_workflow_builder.workflow.graph import Workflow
from vision_workflow_builder.workflow.ports import ImageValue
from vision_workflow_builder.workflow.registry import BlockRegistry
from vision_workflow_builder.workflow.serialization import workflow_hash, workflow_to_document
from vision_workflow_builder.workflow.spec import BlockRef

CLASSES = [{"id": name, "name": name.title()} for name in ("vehicle", "person", "car", "truck", "bus")]


def passthrough_workflow() -> Workflow:
    """Build ``in -> counter`` (model-free, one sink)."""
    return Workflow(
        nodes=(node("in", "image_input@1"), node("count", "counter@1")),
        edges=(edge("e1", "in.image", "count.image"),),
    )


def make_items(folder: Path, count: int) -> list[dict[str, str]]:
    """Write small images and describe them as worker items.

    Args:
        folder: Folder for the images (created).
        count: Number of items.

    Returns:
        The item references.
    """
    folder.mkdir(parents=True, exist_ok=True)
    items = []
    for index in range(count):
        path = folder / f"img{index}.png"
        Image.new("RGB", (64, 48), (index * 10, 0, 0)).save(path)
        items.append({"item_id": f"item{index}", "content_hash": f"hash{index}", "path": str(path)})
    return items


def make_params(workflow: Workflow, items: list[dict[str, str]], **changes: Any) -> dict[str, Any]:
    """Build the worker input of a workflow.

    Args:
        workflow: The workflow.
        items: Item references.
        **changes: Fields that replace the defaults.

    Returns:
        The parameters.
    """
    params = {
        "workflow": workflow_to_document(workflow),
        "workflow_hash": workflow_hash(workflow),
        "classes": CLASSES,
        "model_versions": model_versions(workflow),
        "items": items,
    }
    return params | changes


def run_worker(
    activity_dir: Path,
    params: dict[str, Any],
    registry: BlockRegistry | None = None,
    *,
    production: bool = False,
) -> tuple[int, list[WorkerMessage]]:
    """Write a spec, run the worker and parse its output (heartbeats left out).

    Args:
        activity_dir: Activity folder.
        params: Worker parameters.
        registry: Block types; the fake registry by default.
        production: Run with the worker's own registry (``registry`` is ignored).

    Returns:
        The exit code and the messages.
    """
    activity_dir.mkdir(parents=True, exist_ok=True)
    spec = {"activity": ACTIVITY_ID, "kind": "workflow.run", "params": params}
    (activity_dir / SPEC_FILE_NAME).write_text(json.dumps(spec), encoding="utf-8")
    stream = io.StringIO()
    chosen = None if production else make_registry() if registry is None else registry
    code = run(activity_dir, stream, chosen)
    messages = [parse_line(line, ACTIVITY_ID) for line in stream.getvalue().splitlines()]
    return code, [message for message in messages if message.type is not MessageType.HEARTBEAT]


def stored(activity_dir: Path, item_id: str) -> dict[str, Any]:
    """Read the result file of an item.

    Args:
        activity_dir: Activity folder.
        item_id: Item id.

    Returns:
        The decoded document.
    """
    decoded: dict[str, Any] = json.loads(
        (activity_dir / RESULTS_DIR / f"{item_id}.json").read_text(encoding="utf-8")
    )
    return decoded


def index_lines(activity_dir: Path) -> list[dict[str, Any]]:
    """Read the lines of ``results/index.jsonl`` as written (no de-duplication).

    Args:
        activity_dir: Activity folder.

    Returns:
        The decoded lines in file order.
    """
    text = (activity_dir / RESULTS_DIR / INDEX_NAME).read_text(encoding="utf-8")
    return [json.loads(line) for line in text.splitlines()]


def item_logs(messages: list[WorkerMessage]) -> list[dict[str, Any]]:
    """Return the per-item summaries carried by ``item`` messages.

    Args:
        messages: Parsed worker messages.

    Returns:
        The summaries.
    """
    return [message.payload["item"] for message in messages if message.type is MessageType.ITEM]


def test_source_values_use_the_oriented_size(tmp_path: Path) -> None:
    """A 200 x 100 photo with EXIF orientation 6 enters the workflow as 100 x 200, as the probe reports."""
    path = write_oriented_jpeg(tmp_path / "a.jpg", (200, 100), 6)
    item = {"item_id": "i", "content_hash": "h" * 64, "path": str(path)}
    value = source_values(item, {"in": ["image"]})["in"]["image"]
    assert isinstance(value, ImageValue) and value.image is not None
    assert (value.image.width, value.image.height) == (100, 200)


def test_cascade_runs_every_item_and_stores_results_and_trace(tmp_path: Path) -> None:
    """Each item gets a result file with the final outputs and a trace with timings, counts and statuses."""
    activity = tmp_path / "act"
    items = make_items(tmp_path / "imgs", 3)
    code, messages = run_worker(activity, make_params(cascade_workflow(), items))
    assert code == 0
    assert types_of(messages)[0] is MessageType.HELLO and types_of(messages)[-2:] == [
        MessageType.RESULT,
        MessageType.DONE,
    ]
    result = result_of(messages)
    assert result == {
        "results": RESULTS_DIR,
        "workflow_hash": workflow_hash(cascade_workflow()),
        "items": 3,
        "done": 3,
        "failed": 0,
        "resumed": 0,
    }
    assert [entry["item_id"] for entry in item_logs(messages)] == ["item0", "item1", "item2"]
    document = stored(activity, "item1")
    assert document["status"] == "done" and document["run_id"] == ACTIVITY_ID
    assert document["content_hash"] == "hash1" and document["error"] is None
    assert set(document["outputs"]) == {"out"}  # only the last node of the graph
    trace = {entry["node"]: entry for entry in document["trace"]}
    assert list(trace) == ["in", "slice", "det", "stitch", "filter", "crop", "cls", "out"]
    assert trace["in"]["status"] == "source" and trace["slice"]["block"] == "slice@1"
    assert trace["slice"]["counts"]["tiles"]["items"] >= 1 and trace["slice"]["seconds"] >= 0
    assert (activity / RESULTS_DIR / "item1.json.tmp").exists() is False


def test_cancel_then_resume_skips_finished_items(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """A cancel between items stops the run; running again in the same folder only does the rest."""
    registry = make_registry()
    counter = registry.get(BlockRef("counter", 1))
    assert isinstance(counter, Counter)
    activity = tmp_path / "act"
    params = make_params(passthrough_workflow(), make_items(tmp_path / "imgs", 5))
    polls = iter([False, False, True])
    monkeypatch.setattr(run_workflow, "cancel_requested", lambda _folder: next(polls, True))
    code, messages = run_worker(activity, params, registry)
    assert code == 0 and MessageType.RESULT not in types_of(messages)
    assert counter.runs == 2 and sorted(path.stem for path in (activity / RESULTS_DIR).glob("*.json")) == [
        "item0",
        "item1",
    ]
    assert [line["item_id"] for line in index_lines(activity)] == ["item0", "item1"]
    monkeypatch.undo()
    code, messages = run_worker(activity, params, registry)
    assert code == 0 and counter.runs == 5
    assert [line["item_id"] for line in index_lines(activity)] == [f"item{index}" for index in range(5)]
    assert result_of(messages)["resumed"] == 2 and result_of(messages)["done"] == 5
    assert [entry["item_id"] for entry in item_logs(messages)] == ["item2", "item3", "item4"]


def test_cancel_file_stops_before_the_first_item(tmp_path: Path) -> None:
    """The real cancel file is honoured and no result is written."""
    activity = tmp_path / "act"
    activity.mkdir()
    (activity / CANCEL_FILE_NAME).write_text("")
    code, messages = run_worker(activity, make_params(passthrough_workflow(), make_items(tmp_path / "i", 2)))
    assert code == 0 and MessageType.DONE not in types_of(messages)
    assert not (activity / RESULTS_DIR).exists()


def test_hash_mismatch_is_refused(tmp_path: Path) -> None:
    """A document that does not match the hash the server sent is never run."""
    activity = tmp_path / "act"
    params = make_params(passthrough_workflow(), make_items(tmp_path / "i", 1), workflow_hash="0" * 64)
    code, messages = run_worker(activity, params)
    assert code == 1 and types_of(messages)[-1] is MessageType.ERROR
    assert messages[-1].payload["code"] == "workflow_hash_mismatch"
    assert not (activity / RESULTS_DIR).exists()


def test_changed_workflow_does_not_reuse_old_results(tmp_path: Path) -> None:
    """Results of another workflow hash in the same folder are recomputed."""
    activity = tmp_path / "act"
    items = make_items(tmp_path / "i", 1)
    run_worker(activity, make_params(passthrough_workflow(), items))
    other = Workflow(nodes=(node("in", "image_input@1"),), edges=())
    _, messages = run_worker(activity, make_params(other, items))
    assert result_of(messages)["resumed"] == 0
    assert stored(activity, "item0")["workflow_hash"] == workflow_hash(other)


def test_failed_items_are_reported_and_retried(tmp_path: Path) -> None:
    """A block failure or an unreadable image fails that item only; the next run retries it."""
    activity = tmp_path / "act"
    liar = Workflow(
        nodes=(node("in", "image_input@1"), node("liar", "liar@1")),
        edges=(edge("e1", "in.image", "liar.image"),),
    )
    items = make_items(tmp_path / "i", 2)
    items[1]["path"] = str(tmp_path / "i" / "missing.png")
    _, messages = run_worker(activity, make_params(liar, items))
    assert result_of(messages)["failed"] == 2
    first, second = stored(activity, "item0")["error"], stored(activity, "item1")["error"]
    assert (first["code"], first["node"]) == ("workflow_invalid_block_output", "liar")
    assert (second["code"], second["node"]) == ("unreadable_image", None)
    assert [(line["item_id"], line["status"], line["error_code"]) for line in index_lines(activity)] == [
        ("item0", "failed", "workflow_invalid_block_output"),
        ("item1", "failed", "unreadable_image"),
    ]
    _, messages = run_worker(activity, make_params(passthrough_workflow(), make_items(tmp_path / "i", 2)))
    assert [(line["item_id"], line["status"]) for line in index_lines(activity)] == [
        ("item0", "done"),
        ("item1", "done"),
    ]
    assert result_of(messages) | {"workflow_hash": ""} == {
        "results": RESULTS_DIR,
        "workflow_hash": "",
        "items": 2,
        "done": 2,
        "failed": 0,
        "resumed": 0,
    }


@pytest.mark.parametrize(
    ("changes", "code"),
    [
        ({"workflow": "x"}, "bad_input"),
        ({"workflow": {"schema_version": 1, "nodes": "x"}}, "invalid_workflow"),
        ({"classes": [{"id": "a"}]}, "bad_input"),
        ({"classes": [{"id": "a", "name": "A"}, {"id": "a", "name": "B"}]}, "bad_input"),
        ({"items": []}, "bad_input"),
        ({"items": [{"item_id": "a"}]}, "bad_input"),
        ({"items": [{"item_id": "../x", "content_hash": "h", "path": "p"}]}, "bad_input"),
        ({"items": [{"item_id": "a", "content_hash": "h", "path": "p"}] * 2}, "bad_input"),
    ],
)
def test_unusable_input_is_reported(tmp_path: Path, changes: dict[str, Any], code: str) -> None:
    """Malformed input ends the run with a coded error before any item runs."""
    params = make_params(passthrough_workflow(), make_items(tmp_path / "i", 1))
    if "workflow" in changes and isinstance(changes["workflow"], dict):
        changes = changes | {"workflow_hash": "x"}
    code_exit, messages = run_worker(tmp_path / "act", params | changes)
    assert code_exit == 1 and messages[-1].payload["code"] == code


def test_invalid_workflow_is_reported(tmp_path: Path) -> None:
    """A block the worker does not know ends the run with the validation code."""
    params = make_params(passthrough_workflow(), make_items(tmp_path / "i", 1))
    code, messages = run_worker(tmp_path / "act", params, BlockRegistry())
    assert code == 1 and messages[-1].payload["code"] == "workflow_unknown_block"


def test_build_registry_runs_the_model_blocks_with_their_executors() -> None:
    """The production registry has the built-in blocks, each model block replaced by its ONNX executor."""
    registry = build_registry()
    assert isinstance(registry.get(BlockRef("detect", 1)), OnnxDetect)
    assert isinstance(registry.get(BlockRef("classify", 1)), OnnxClassify)
    assert isinstance(registry.get(BlockRef("segment_semantic", 1)), OnnxSegmentSemantic)
    assert isinstance(registry.get(BlockRef("zero_shot_detect", 1)), OnnxZeroShotDetect)
    assert registry.find(BlockRef("image_input", 1)) is None


DETECT_NODE = node("det", "detect@1", {"model_id": "m"}, ("person", "car"))


def detect_params(
    tmp_path: Path, models: dict[str, Any] | None = None, workflow: Workflow | None = None
) -> dict[str, Any]:
    """Build the worker input of a Detect workflow on one 200 x 100 image with the synthetic detector.

    Args:
        tmp_path: Temporary folder.
        models: Model entries; the synthetic detector as ``m`` by default.
        workflow: Workflow with the Detect node ``det``; ``Input -> Detect`` by default.

    Returns:
        The parameters.
    """
    workflow = workflow or Workflow(
        nodes=(node("in", "input@1"), DETECT_NODE), edges=(edge("e1", "in.image", "det.image"),)
    )
    model = tmp_path / "model.onnx"
    model.write_bytes(detector_model([(32, 32, 32, 16, 1, 0.9)], 2))
    image = tmp_path / "image.png"
    Image.new("RGB", (200, 100)).save(image)
    entry = {"path": str(model), "version": "v1", "input_width": 64, "input_height": 64, "class_count": 2}
    items = [{"item_id": "item0", "content_hash": "hash0", "path": str(image)}]
    return make_params(workflow, items, model_versions={"det": "v1"}, models=models or {"m": entry})


def test_detect_runs_in_the_worker_with_boxes_in_image_pixels(tmp_path: Path) -> None:
    """The real Detect executor runs the ONNX model on the item; boxes are in the item's pixels."""
    activity = tmp_path / "act"
    code, messages = run_worker(activity, detect_params(tmp_path), production=True)
    assert code == 0 and result_of(messages)["done"] == 1
    found = stored(activity, "item0")["outputs"]["det"]["detections"]["items"]
    assert [(item["class_id"], item["region_id"]) for item in found] == [("car", "det-t0-0")]
    assert found[0]["box"] == pytest.approx([50, 25, 150, 75])


def test_slice_detect_stitch_gives_full_image_boxes(tmp_path: Path) -> None:
    """Input -> Slice -> Detect -> Stitch: the model runs on each tile; Stitch returns full-image boxes."""
    workflow = Workflow(
        nodes=(
            node("in", "input@1"),
            node("slice", "slice@1", {"tile_size": 100, "overlap_ratio": 0.0}),
            DETECT_NODE,
            node("stitch", "stitch@1"),
        ),
        edges=(
            edge("e1", "in.image", "slice.image"),
            edge("e2", "in.image", "det.image"),
            edge("e3", "slice.tiles", "det.tiles"),
            edge("e4", "det.detections", "stitch.detections"),
            edge("e5", "slice.tiles", "stitch.tiles"),
        ),
    )
    activity = tmp_path / "act"
    code, messages = run_worker(activity, detect_params(tmp_path, workflow=workflow), production=True)
    assert code == 0 and result_of(messages)["done"] == 1
    found = stored(activity, "item0")["outputs"]["stitch"]["detections"]["items"]
    assert [item["class_id"] for item in found] == ["car", "car"]
    assert sorted(item["box"] for item in found) == [
        pytest.approx([25, 37.5, 75, 62.5]),
        pytest.approx([125, 37.5, 175, 62.5]),
    ]
    assert all(item["transform"] == [] for item in found)


def test_detect_crop_classify_attach_output_cascade_runs_both_models(tmp_path: Path) -> None:
    """Input -> Detect -> Crop -> Classify -> Attach labels -> Output runs both real models.

    A second Classify on the whole image gives a whole-image row; both report rows name the node behind them.
    """
    workflow = Workflow(
        nodes=(
            node("in", "input@1"),
            DETECT_NODE,
            node("crop", "crop@1", {"pad_ratio": 0}),
            node("cls", "classify@1", {"model_id": "c", "top_k": 2}, ("car", "truck", "bus")),
            node("scene", "classify@1", {"model_id": "c"}, ("car", "truck", "bus")),
            node("attach", "attach_labels@1", {"top_k": 2}),
            node("out", "output@1"),
        ),
        edges=(
            edge("e1", "in.image", "det.image"),
            edge("e2", "in.image", "crop.image"),
            edge("e3", "det.detections", "crop.detections"),
            edge("e4", "in.image", "cls.image"),
            edge("e5", "crop.crops", "cls.crops"),
            edge("e6", "det.detections", "attach.detections"),
            edge("e7", "cls.classifications", "attach.classifications"),
            edge("e8", "in.image", "out.image"),
            edge("e9", "attach.detections", "out.detections"),
            edge("e10", "in.image", "scene.image"),
            edge("e11", "scene.classifications", "out.classifications"),
        ),
    )
    params = detect_params(tmp_path, workflow=workflow)
    classifier = tmp_path / "classifier.onnx"
    classifier.write_bytes(classifier_model([0.1, 0.3, 0.6]))
    params["models"]["c"] = {
        "path": str(classifier),
        "version": "v2",
        "input_width": 64,
        "input_height": 64,
        "class_count": 3,
        "head": "class_scores",
        "task": "classification",
    }
    params["model_versions"] = {"det": "v1", "cls": "v2", "scene": "v2"}
    activity = tmp_path / "act"
    code, messages = run_worker(activity, params, production=True)
    assert code == 0 and result_of(messages)["done"] == 1
    report = json.loads((activity / RESULTS_DIR / "item0.report.json").read_text(encoding="utf-8"))
    rows = [
        (r["source"], r["source_node"], r["class_id"], r["box"], [label["class_id"] for label in r["labels"]])
        for r in report["regions"]
    ]
    assert rows == [
        ("detections", "attach", "car", pytest.approx([50, 25, 150, 75]), ["bus", "truck"]),
        ("classifications", "scene", "bus", [0.0, 0.0, 200.0, 100.0], []),
    ]


def test_detect_crop_segment_output_cascade_reports_each_class_at_its_place(tmp_path: Path) -> None:
    """Input -> Detect -> Crop -> Semantic segmentation -> Output runs both real models.

    The segmenter's classes come back inside the detected box of the full image, one report row per class
    with its pixel area and RLE mask, next to the detection row.
    """
    workflow = Workflow(
        nodes=(
            node("in", "input@1"),
            DETECT_NODE,
            node("crop", "crop@1", {"pad_ratio": 0}),
            node("seg", "segment_semantic@1", {"model_id": "s"}, (None, "truck", "bus")),
            node("out", "output@1"),
        ),
        edges=(
            edge("e1", "in.image", "det.image"),
            edge("e2", "in.image", "crop.image"),
            edge("e3", "det.detections", "crop.detections"),
            edge("e4", "in.image", "seg.image"),
            edge("e5", "crop.crops", "seg.crops"),
            edge("e6", "in.image", "out.image"),
            edge("e7", "det.detections", "out.detections"),
            edge("e8", "seg.semantic_mask", "out.semantic_mask"),
        ),
    )
    params = detect_params(tmp_path, workflow=workflow)
    segmenter = tmp_path / "segmenter.onnx"
    high = 4.0
    segmenter.write_bytes(segmenter_model([[[0.0, 0.0]] * 2, [[high, 0.0]] * 2, [[0.0, high]] * 2]))
    params["models"]["s"] = {
        "path": str(segmenter),
        "version": "v3",
        "input_width": 64,
        "input_height": 64,
        "class_count": 3,
        "head": "class_map",
        "task": "semantic_segmentation",
    }
    params["model_versions"] = {"det": "v1", "seg": "v3"}
    activity = tmp_path / "act"
    code, messages = run_worker(activity, params, production=True)
    assert code == 0 and result_of(messages)["done"] == 1
    report = json.loads((activity / RESULTS_DIR / "item0.report.json").read_text(encoding="utf-8"))
    rows = [
        (r["source"], r["source_node"], r["class_id"], r["box"], r.get("area")) for r in report["regions"]
    ]
    assert rows == [
        ("detections", "det", "car", pytest.approx([50, 25, 150, 75]), None),
        ("semantic_mask", "seg", "truck", [50.0, 25.0, 100.0, 75.0], 2500),
        ("semantic_mask", "seg", "bus", [100.0, 25.0, 150.0, 75.0], 2500),
    ]
    mask = report["regions"][1]["mask"]
    assert (mask["width"], mask["height"], sum(mask["counts"][1::2])) == (200, 100, 2500)


def test_a_text_prompt_detects_objects_on_a_sample_image_in_the_worker(tmp_path: Path) -> None:
    """Input -> Zero-shot detect -> NMS -> Output: the prompt "car" finds the box the model gives it."""
    workflow = Workflow(
        nodes=(
            node("in", "input@1"),
            node("zs", "zero_shot_detect@1", {"model_id": "z", "prompts": ["car"]}, ("car",)),
            node("nms", "nms@1"),
            node("out", "output@1"),
        ),
        edges=(
            edge("e1", "in.image", "zs.image"),
            edge("e2", "zs.detections", "nms.detections"),
            edge("e3", "in.image", "out.image"),
            edge("e4", "nms.detections", "out.detections"),
        ),
    )
    owl = tmp_path / "owl.onnx"
    owl.write_bytes(zero_shot_model([[-5.0, 3.0]], [[0.5, 0.25, 0.5, 0.25]], vocabulary=["person", "car"]))
    entry = {
        "path": str(owl),
        "version": "owl-v1",
        "input_width": 64,
        "input_height": 64,
        "class_count": 2,
        "class_names": ["person", "car"],
        "head": "text_queries",
        "task": "zero_shot_detection",
    }
    params = detect_params(tmp_path, {"z": entry}, workflow) | {"model_versions": {"zs": "owl-v1"}}
    activity = tmp_path / "act"
    code, messages = run_worker(activity, params, production=True)
    assert code == 0 and result_of(messages)["done"] == 1
    report = json.loads((activity / RESULTS_DIR / "item0.report.json").read_text(encoding="utf-8"))
    assert [(r["source_node"], r["class_id"], r["box"]) for r in report["regions"]] == [
        ("nms", "car", pytest.approx([50, 25, 150, 75]))
    ]


def test_malformed_model_entry_is_bad_input(tmp_path: Path) -> None:
    """A model entry without its fields ends the run before any item."""
    code, messages = run_worker(
        tmp_path / "act", detect_params(tmp_path, {"m": {"path": "x"}}), production=True
    )
    assert code == 1 and messages[-1].payload["code"] == "bad_input"


def test_main_reads_the_activity_folder_from_argv(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    """The entry point runs with the production registry and prints protocol lines."""
    activity = tmp_path / "act"
    activity.mkdir()
    params = make_params(passthrough_workflow(), make_items(tmp_path / "i", 1))
    spec = {"activity": ACTIVITY_ID, "kind": "workflow.run", "params": params}
    (activity / SPEC_FILE_NAME).write_text(json.dumps(spec), encoding="utf-8")
    assert main([sys.argv[0], str(activity)]) == 1
    assert "workflow_unknown_block" in capsys.readouterr().out


@pytest.mark.parametrize("item_ids", [["img0", "img1"], ["video1-f000012", "video1-f000013"]])
def test_input_block_feeds_images_and_video_frames(tmp_path: Path, item_ids: list[str]) -> None:
    """The real Input block gets each item (an image or a video frame, both blobs) of the run."""
    activity = tmp_path / "act"
    items = [
        item | {"item_id": item_id}
        for item, item_id in zip(make_items(tmp_path / "i", 2), item_ids, strict=True)
    ]
    code, messages = run_worker(activity, make_params(input_chain_workflow(), items), fan_in_registry())
    assert code == 0 and result_of(messages)["done"] == 2
    for item in items:
        document = stored(activity, item["item_id"])
        trace = {entry["node"]: entry["status"] for entry in document["trace"]}
        assert document["content_hash"] == item["content_hash"] and trace["in"] == "source"
        assert trace["nms"] == "ran" and document["outputs"]["nms"]["detections"]["items"]


def test_output_block_files_are_written_next_to_each_item_result(tmp_path: Path) -> None:
    """With an Output block each done item gets a report JSON, CSV and overlay before its result file."""
    workflow = Workflow(
        nodes=(
            node("in", "input@1"),
            node("cut", "slice@1", {"tile_size": 640}),
            node("det", "fake_detect@1", {"box": [4, 4, 20, 12], "score": 0.75}, ("car",)),
            node("out", "output@1"),
        ),
        edges=(
            edge("e1", "in.image", "cut.image"),
            edge("e2", "cut.tiles", "det.tiles"),
            edge("e3", "in.image", "out.image"),
            edge("e4", "det.detections", "out.detections"),
        ),
    )
    activity = tmp_path / "act"
    items = make_items(tmp_path / "i", 2)
    code, _ = run_worker(activity, make_params(workflow, items), fan_in_registry())
    assert code == 0
    for item in items:
        document = stored(activity, item["item_id"])
        names = {kind: f"{item['item_id']}{suffix}" for kind, suffix in SUFFIXES.items()}
        assert document["files"] == names
        report = json.loads((activity / RESULTS_DIR / names["json"]).read_text(encoding="utf-8"))
        assert [(r["class_name"], r["box"]) for r in report["regions"]] == [("Car", [4.0, 4.0, 20.0, 12.0])]
        with Image.open(activity / RESULTS_DIR / names["overlay"]) as overlay:
            assert overlay.size == (64, 48)
        assert (activity / RESULTS_DIR / names["csv"]).read_text(encoding="utf-8-sig").count("\n") == 2
    assert [
        (line["item_id"], line["region_count"], line["class_counts"]) for line in index_lines(activity)
    ] == [
        ("item0", 1, {"car": 1}),
        ("item1", 1, {"car": 1}),
    ]


def test_input_file_replaces_the_params_in_the_spec(tmp_path: Path) -> None:
    """The workflow and items can come from ``input.json``; a missing file is reported as bad input."""
    activity = tmp_path / "act"
    params = make_params(passthrough_workflow(), make_items(tmp_path / "i", 2))
    write_input(activity, params)
    code, messages = run_worker(activity, {"input_file": INPUT_FILE_NAME})
    assert code == 0 and result_of(messages)["done"] == 2
    (activity / INPUT_FILE_NAME).unlink()
    code, messages = run_worker(activity, {"input_file": INPUT_FILE_NAME})
    assert code == 1 and messages[-1].payload["code"] == "bad_input"
