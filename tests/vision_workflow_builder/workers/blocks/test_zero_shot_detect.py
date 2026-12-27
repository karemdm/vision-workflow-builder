"""Tests for vision_workflow_builder.workers.blocks.zero_shot_detect.

The model is a tiny synthetic OWL-style ONNX file (``zero_shot_model``) with a 64 x 64 input and the
vocabulary ``cat, dog, bird``; no real weights are read.
"""

from dataclasses import replace
from pathlib import Path
from typing import Any

import pytest
from PIL import Image
from tests.fixtures.models.onnx_builder import zero_shot_model

from vision_workflow_builder.workers.blocks.model_runtime import ModelFile, ModelRuntime
from vision_workflow_builder.workers.blocks.onnx_sessions import SessionCache
from vision_workflow_builder.workers.blocks.zero_shot_detect import OnnxZeroShotDetect
from vision_workflow_builder.workflow.blocks.crop import Crop
from vision_workflow_builder.workflow.errors import WorkflowError, WorkflowErrorCode
from vision_workflow_builder.workflow.geometry import Box
from vision_workflow_builder.workflow.ports import (
    CropsValue,
    Detection,
    DetectionsValue,
    ImageRef,
    ImageValue,
    PortValueBase,
)
from vision_workflow_builder.workflow.spec import BlockContext

IMAGE_HASH = "i" * 64
VOCABULARY = ("cat", "dog", "bird")
CONTEXT = BlockContext("zs", class_set=frozenset({"feline", "canine"}))
STORED = ImageValue(image=ImageRef(content_hash=IMAGE_HASH, width=200, height=100))
LOGITS = [[3.0, -4.0, -4.0], [-4.0, 2.0, -4.0], [2.5, -4.0, -4.0], [-4.0, -4.0, 4.0]]
"""Box 0 and box 2 are cats (box 2 overlaps box 0), box 1 a dog, box 3 a bird."""
BOXES = [
    [0.25, 0.125, 0.2, 0.1],
    [0.75, 0.25, 0.1, 0.2],
    [0.26, 0.125, 0.2, 0.1],
    [0.5, 0.4, 0.2, 0.2],
]
"""Relative to the 200 x 200 padded square: box 0 is (30, 15, 70, 35), box 1 (140, 30, 160, 70)."""


def owl_file(folder: Path, **options: Any) -> ModelFile:
    """Write the synthetic zero-shot detector.

    Args:
        folder: Folder for the file.
        **options: Options of ``zero_shot_model``.

    Returns:
        The model description given to the worker.
    """
    path = folder / "owl.onnx"
    path.write_bytes(zero_shot_model(LOGITS, BOXES, vocabulary=VOCABULARY, **options))
    return ModelFile(
        str(path), "o" * 64, 64, 64, len(VOCABULARY), "text_queries", "zero_shot_detection", VOCABULARY
    )


def make_block(
    tmp_path: Path,
    model: ModelFile | None = None,
    class_set: tuple[str | None, ...] = ("feline", "canine"),
) -> OnnxZeroShotDetect:
    """Build the executor with a 200 x 100 image and the model ``m``.

    Args:
        tmp_path: Temporary folder.
        model: Model ``m``; the synthetic detector by default.
        class_set: Class set of the node ``zs``.

    Returns:
        The executor.
    """
    image = tmp_path / "image.png"
    Image.new("RGB", (200, 100), (40, 80, 120)).save(image)
    runtime = ModelRuntime(
        models={"m": model or owl_file(tmp_path)},
        images={IMAGE_HASH: str(image)},
        class_sets={"zs": class_set},
    )
    return OnnxZeroShotDetect(runtime, SessionCache())


def run_block(
    block: OnnxZeroShotDetect,
    image: ImageValue | None = None,
    crops: CropsValue | None = None,
    **params: object,
) -> DetectionsValue:
    """Run the executor on the stored image.

    Args:
        block: The executor.
        image: Input value; the whole stored image by default.
        crops: Optional ``crops`` input.
        **params: Parameters over ``model_id="m"`` and the prompts ``Cat, dog``.

    Returns:
        The detections.
    """
    inputs: dict[str, PortValueBase] = {"image": image or STORED}
    if crops is not None:
        inputs["crops"] = crops
    raw = {"model_id": "m", "prompts": ["Cat", "dog"], **params}
    out = block.run(inputs, block.parse_params(raw), CONTEXT)["detections"]
    assert isinstance(out, DetectionsValue)
    return out


def found(value: DetectionsValue) -> list[tuple[str, tuple[float, ...], float, str]]:
    """Read class, rounded box, rounded score and region id of detections.

    Args:
        value: The detections.

    Returns:
        One tuple per detection.
    """
    return [
        (item.class_id, tuple(round(v, 2) for v in item.box.as_tuple()), round(item.score, 3), item.region_id)
        for item in value.items
    ]


def test_a_text_prompt_detects_objects_on_a_sample_image(tmp_path: Path) -> None:
    """Prompts map to the class set by position; NMS merges the overlapping cats; the bird is not asked."""
    assert found(run_block(make_block(tmp_path))) == [
        ("feline", (30.0, 15.0, 70.0, 35.0), 0.953, "zs-t0-0"),
        ("canine", (140.0, 30.0, 160.0, 70.0), 0.881, "zs-t0-1"),
    ]


def test_score_overlap_and_limit_parameters_apply(tmp_path: Path) -> None:
    """A higher floor drops the dog, a loose overlap keeps both cats, the limit keeps the best."""
    block = make_block(tmp_path)
    assert [item.class_id for item in run_block(block, min_score=0.9).items] == ["feline"]
    assert [item.class_id for item in run_block(block, iou_threshold=0.95).items] == [
        "feline",
        "feline",
        "canine",
    ]
    assert len(run_block(block, max_detections=1).items) == 1


def test_a_prompt_not_used_is_never_asked(tmp_path: Path) -> None:
    """With the cat prompt marked "Not used", only the dog is looked for."""
    out = run_block(make_block(tmp_path, class_set=(None, "canine")))
    assert [item.class_id for item in out.items] == ["canine"]
    assert run_block(make_block(tmp_path, class_set=(None,))).items == ()


def test_each_crop_is_searched_in_its_own_pixels(tmp_path: Path) -> None:
    """Crop -> Zero-shot detect: detections carry the crop's transform."""
    regions = DetectionsValue(items=(Detection(box=Box(0, 0, 100, 100), class_id="any", region_id="r1"),))
    crop = Crop()
    crops = crop.run({"image": STORED, "detections": regions}, crop.parse_params({"pad_ratio": 0}), CONTEXT)
    assert isinstance(crops["crops"], CropsValue)
    out = run_block(make_block(tmp_path), crops=crops["crops"])
    assert [item.class_id for item in out.items] == ["feline", "canine"]
    assert all(item.transform == crops["crops"].items[0].transform for item in out.items)


def test_an_empty_image_or_no_crop_gives_no_detection(tmp_path: Path) -> None:
    """Nothing to look at is not an error."""
    block = make_block(tmp_path)
    assert run_block(block, ImageValue()).items == ()
    assert run_block(block, crops=CropsValue()).items == ()


@pytest.mark.parametrize(
    ("model", "params", "message"),
    [
        (
            ModelFile("x.onnx", "x" * 64, 32, 32, 3, "raw", "detection"),
            {},
            "is a detection model, not a zero-shot detector",
        ),
        (None, {"model_id": "other"}, "model 'other' was not given to the worker"),
        (None, {"prompts": ["horse"]}, "does not know every prompt"),
    ],
)
def test_a_missing_or_wrong_model_or_prompt_fails_the_node(
    tmp_path: Path, model: ModelFile | None, params: dict[str, object], message: str
) -> None:
    """An unknown model, a model of another task or a prompt outside the vocabulary is ``BLOCK_FAILED``."""
    with pytest.raises(WorkflowError, match=message) as caught:
        run_block(make_block(tmp_path, model), **params)
    assert caught.value.code is WorkflowErrorCode.BLOCK_FAILED and caught.value.node_id == "zs"


@pytest.mark.parametrize(
    ("change", "message"),
    [
        ({"path": "missing.onnx"}, "model_load_failed"),
        (
            {"class_count": 4, "class_names": (*VOCABULARY, "fish")},
            r"'logits' \[1, 4, 3\] is not \[1, boxes, 4\]",
        ),
    ],
)
def test_unusable_model_fails_the_node(tmp_path: Path, change: dict[str, Any], message: str) -> None:
    """A file ONNX Runtime cannot load, or outputs that do not match the vocabulary, are ``BLOCK_FAILED``."""
    model = replace(owl_file(tmp_path), **change)
    with pytest.raises(WorkflowError, match=message) as caught:
        run_block(make_block(tmp_path, model))
    assert caught.value.code is WorkflowErrorCode.BLOCK_FAILED


def test_a_model_without_the_named_outputs_fails_the_node(tmp_path: Path) -> None:
    """Outputs named otherwise cannot be fetched by name: ``BLOCK_FAILED``, not a crash."""
    model = owl_file(tmp_path, output_names=("scores", "boxes"))
    with pytest.raises(WorkflowError) as caught:
        run_block(make_block(tmp_path, model))
    assert caught.value.code is WorkflowErrorCode.BLOCK_FAILED
