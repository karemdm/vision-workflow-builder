"""Tests for vision_workflow_builder.workers.blocks.segment_semantic."""

from dataclasses import replace
from pathlib import Path
from typing import Any

import numpy as np
import pytest
from PIL import Image
from tests.fixtures.models.onnx_builder import segmenter_model

from vision_workflow_builder.workers.blocks.detect import FLOAT16_INPUT
from vision_workflow_builder.workers.blocks.model_runtime import ModelFile, ModelRuntime
from vision_workflow_builder.workers.blocks.onnx_sessions import SessionCache
from vision_workflow_builder.workers.blocks.segment_semantic import OnnxSegmentSemantic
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
    RleMask,
    SemanticMaskValue,
)
from vision_workflow_builder.workflow.spec import BlockContext

IMAGE_HASH = "i" * 64
CONTEXT = BlockContext("seg", class_set=frozenset({"road", "car"}))
STORED = ImageValue(image=ImageRef(content_hash=IMAGE_HASH, width=200, height=100))
HIGH = 4.0
MAPS = [[[0.0, 0.0], [0.0, 0.0]], [[HIGH, 0.0], [HIGH, 0.0]], [[0.0, HIGH], [0.0, HIGH]]]
"""Logits of background, road and car on a 2 x 2 grid: road on the left column, car on the right one."""


def segmenter_file(folder: Path, maps: list[list[list[float]]] = MAPS, **options: Any) -> ModelFile:
    """Write the synthetic three-class segmenter.

    Args:
        folder: Folder for the file.
        maps: Scores the model always returns.
        **options: Options of ``segmenter_model``.

    Returns:
        The model description given to the worker.
    """
    path = folder / "segmenter.onnx"
    path.write_bytes(segmenter_model(maps, **options))
    return ModelFile(str(path), "s" * 64, 64, 64, len(maps), "class_map", "semantic_segmentation")


def make_block(
    tmp_path: Path,
    model: ModelFile | None = None,
    sessions: SessionCache | None = None,
    class_set: tuple[str | None, ...] = (None, "road", "car"),
) -> OnnxSegmentSemantic:
    """Build the executor with a 200 x 100 image and the model ``m``.

    Args:
        tmp_path: Temporary folder.
        model: Model ``m``; the synthetic segmenter by default.
        sessions: Session cache; a fresh one by default.
        class_set: Class set of the node ``seg``.

    Returns:
        The executor.
    """
    image = tmp_path / "image.png"
    Image.new("RGB", (200, 100), (40, 80, 120)).save(image)
    runtime = ModelRuntime(
        models={"m": model or segmenter_file(tmp_path)},
        images={IMAGE_HASH: str(image)},
        class_sets={"seg": class_set},
    )
    return OnnxSegmentSemantic(runtime, SessionCache() if sessions is None else sessions)


def run_block(
    block: OnnxSegmentSemantic,
    image: ImageValue | None = None,
    crops: CropsValue | None = None,
    **params: object,
) -> SemanticMaskValue:
    """Run the executor on the stored image.

    Args:
        block: The executor.
        image: Input value; the whole stored image by default.
        crops: Optional ``crops`` input.
        **params: Parameters over ``model_id="m"``.

    Returns:
        The semantic mask.
    """
    inputs: dict[str, PortValueBase] = {"image": image or STORED}
    if crops is not None:
        inputs["crops"] = crops
    out = block.run(inputs, block.parse_params({"model_id": "m", **params}), CONTEXT)["semantic_mask"]
    assert isinstance(out, SemanticMaskValue)
    return out


def areas(value: SemanticMaskValue) -> dict[str, int]:
    """Count the pixels of each class.

    Args:
        value: The semantic mask.

    Returns:
        Pixels by class id.
    """
    return {entry.class_id: entry.mask.area for entry in value.masks}


def test_the_whole_image_gets_a_class_for_every_pixel_at_its_own_size(tmp_path: Path) -> None:
    """The 2 x 2 grid is scaled back onto the 200 x 100 image: road on the left half, car on the right."""
    value = run_block(make_block(tmp_path))
    assert value.transform.is_identity and areas(value) == {"road": 10_000, "car": 10_000}
    road = value.masks[0].mask.to_rows()
    assert road[0][99] and not road[0][100] and (road[0][0], road[99][0]) == (True, True)
    assert all(0.5 < entry.score < 0.97 for entry in value.masks)


def test_unused_classes_and_low_scores_leave_pixels_without_a_class(tmp_path: Path) -> None:
    """A class marked "Not used" never gives its pixels to another class; ``min_score`` trims edges."""
    assert areas(run_block(make_block(tmp_path, class_set=(None, None, "car")))) == {"car": 10_000}
    trimmed = areas(run_block(make_block(tmp_path), min_score=0.9))
    assert set(trimmed) == {"road", "car"} and 0 < trimmed["road"] < 10_000
    assert areas(run_block(make_block(tmp_path), min_area=10_001)) == {}


def test_each_crop_is_segmented_and_put_back_at_its_place(tmp_path: Path) -> None:
    """Crop -> Semantic segmentation: each crop's classes go back to its place in the image.

    Every crop is stretched to the input; pixels outside the crops have no class.
    """
    regions = DetectionsValue(
        items=(
            Detection(box=Box(20, 10, 120, 60), class_id="vehicle", region_id="r1"),
            Detection(box=Box(150, 0, 200, 50), class_id="vehicle", region_id="r2"),
        )
    )
    crop = Crop()
    crops = crop.run({"image": STORED, "detections": regions}, crop.parse_params({"pad_ratio": 0}), CONTEXT)
    assert isinstance(crops["crops"], CropsValue)
    value = run_block(make_block(tmp_path), crops=crops["crops"])
    assert areas(value) == {"road": 50 * 50 + 25 * 50, "car": 50 * 50 + 25 * 50}
    road = value.masks[0].mask.to_rows()
    assert road[10][20] and road[59][69] and not road[10][70] and not road[60][20] and road[0][150]
    assert run_block(make_block(tmp_path), crops=CropsValue()).masks == ()


def test_an_empty_image_gives_an_empty_mask(tmp_path: Path) -> None:
    """An empty image is not an error."""
    assert run_block(make_block(tmp_path), ImageValue()) == SemanticMaskValue()


@pytest.mark.parametrize(
    ("model", "message"),
    [
        (
            ModelFile("x.onnx", "x" * 64, 32, 32, 3, "class_scores", "classification"),
            "is a classification model, not a semantic segmenter",
        ),
        (None, "model 'other' was not given to the worker"),
    ],
)
def test_a_missing_or_wrong_model_fails_the_node(
    tmp_path: Path, model: ModelFile | None, message: str
) -> None:
    """An unknown model or a classifier is ``BLOCK_FAILED`` on the node."""
    block = make_block(tmp_path, model)
    params = {} if model is not None else {"model_id": "other"}
    with pytest.raises(WorkflowError, match=message) as caught:
        run_block(block, **params)
    assert caught.value.code is WorkflowErrorCode.BLOCK_FAILED and caught.value.node_id == "seg"


@pytest.mark.parametrize(
    ("options", "class_count", "message"),
    [
        ({"op_type": "NoSuchOperator"}, 3, "model_load_failed: the model cannot be loaded"),
        ({}, 4, "not a segmentation output with 4 classes"),
    ],
)
def test_unusable_model_fails_the_node(
    tmp_path: Path, options: dict[str, Any], class_count: int, message: str
) -> None:
    """A model ONNX Runtime refuses, or whose output does not match its classes, is ``BLOCK_FAILED``."""
    model = replace(segmenter_file(tmp_path, **options), class_count=class_count)
    with pytest.raises(WorkflowError, match=message) as caught:
        run_block(make_block(tmp_path, model))
    assert caught.value.code is WorkflowErrorCode.BLOCK_FAILED


class FakeInput:
    """Input description of a fake session."""

    name = "images"
    type = FLOAT16_INPUT


class Float16Session:
    """Session with a float16 input and no metadata that records the tensor it gets."""

    def __init__(self) -> None:
        """Start with no call recorded."""
        self.dtypes: list[np.dtype[Any]] = []

    def get_inputs(self) -> list[FakeInput]:
        """Describe the input.

        Returns:
            One float16 input.
        """
        return [FakeInput()]

    def run(self, names: object, feeds: dict[str, np.ndarray]) -> list[np.ndarray]:
        """Record the input type and return equal scores everywhere.

        Args:
            names: Requested outputs (all).
            feeds: Input tensors by name.

        Returns:
            Three equal maps of one cell.
        """
        self.dtypes.append(feeds["images"].dtype)
        return [np.zeros((1, 3, 1, 1), dtype=np.float16)]


def test_float16_models_get_a_float16_tensor_and_ties_go_to_the_first_class(tmp_path: Path) -> None:
    """The input tensor follows the session's declared input type; equal scores pick the lowest index."""
    session = Float16Session()
    model = ModelFile("unused.onnx", "f" * 64, 32, 32, 3, "class_map", "semantic_segmentation")
    block = make_block(tmp_path, model, SessionCache(lambda path: session), ("road", "car", None))
    value = run_block(block)
    assert [(entry.class_id, entry.mask, round(entry.score, 6)) for entry in value.masks] == [
        ("road", RleMask(width=200, height=100, counts=(0, 20_000)), round(1 / 3, 6))
    ]
    assert session.dtypes == [np.dtype(np.float16)]
