"""Tests for vision_workflow_builder.workers.blocks.classify."""

from dataclasses import replace
from pathlib import Path
from typing import Any

import numpy as np
import pytest
from PIL import Image
from tests.fixtures.models.onnx_builder import classifier_model

from vision_workflow_builder.workers.blocks.classify import OnnxClassify, model_metadata
from vision_workflow_builder.workers.blocks.detect import FLOAT16_INPUT
from vision_workflow_builder.workers.blocks.model_runtime import ModelFile, ModelRuntime
from vision_workflow_builder.workers.blocks.onnx_sessions import SessionCache
from vision_workflow_builder.workflow.blocks.crop import Crop
from vision_workflow_builder.workflow.errors import WorkflowError, WorkflowErrorCode
from vision_workflow_builder.workflow.geometry import Box
from vision_workflow_builder.workflow.ports import (
    ClassificationsValue,
    CropsValue,
    Detection,
    DetectionsValue,
    ImageRef,
    ImageValue,
    PortValueBase,
)
from vision_workflow_builder.workflow.spec import BlockContext

IMAGE_HASH = "i" * 64
CONTEXT = BlockContext("cls", class_set=frozenset({"car", "truck", "bus"}))
STORED = ImageValue(image=ImageRef(content_hash=IMAGE_HASH, width=200, height=100))
LOGITS = [0.0, np.log(3.0), np.log(6.0)]
"""Softmax: 0.1, 0.3, 0.6."""


def classifier_file(folder: Path, scores: list[float] = LOGITS, **options: Any) -> ModelFile:
    """Write the synthetic three-class classifier.

    Args:
        folder: Folder for the file.
        scores: Scores the model always returns.
        **options: Options of ``classifier_model``.

    Returns:
        The model description given to the worker.
    """
    path = folder / "classifier.onnx"
    path.write_bytes(classifier_model(scores, **options))
    return ModelFile(str(path), "c" * 64, 64, 64, len(scores), "class_scores", "classification")


def make_block(
    tmp_path: Path,
    model: ModelFile | None = None,
    sessions: SessionCache | None = None,
    class_set: tuple[str | None, ...] = ("car", "truck", "bus"),
) -> OnnxClassify:
    """Build the executor with a 200 x 100 image and the model ``m``.

    Args:
        tmp_path: Temporary folder.
        model: Model ``m``; the synthetic classifier by default.
        sessions: Session cache; a fresh one by default.
        class_set: Class set of the node ``cls``.

    Returns:
        The executor.
    """
    image = tmp_path / "image.png"
    Image.new("RGB", (200, 100), (40, 80, 120)).save(image)
    runtime = ModelRuntime(
        models={"m": model or classifier_file(tmp_path)},
        images={IMAGE_HASH: str(image)},
        class_sets={"cls": class_set},
    )
    return OnnxClassify(runtime, SessionCache() if sessions is None else sessions)


def run_block(
    block: OnnxClassify, image: ImageValue | None = None, crops: CropsValue | None = None, **params: object
) -> ClassificationsValue:
    """Run the executor on the stored image.

    Args:
        block: The executor.
        image: Input value; the whole stored image by default.
        crops: Optional ``crops`` input.
        **params: Parameters over ``model_id="m"``.

    Returns:
        The classifications.
    """
    inputs: dict[str, PortValueBase] = {"image": image or STORED}
    if crops is not None:
        inputs["crops"] = crops
    out = block.run(inputs, block.parse_params({"model_id": "m", **params}), CONTEXT)["classifications"]
    assert isinstance(out, ClassificationsValue)
    return out


def labels(value: ClassificationsValue) -> list[tuple[str | None, list[tuple[str, float]]]]:
    """Read region ids and classes of classifications.

    Args:
        value: The classifications.

    Returns:
        ``(region id, [(class, score)])`` per classification.
    """
    return [(item.region_id, [(s.class_id, round(s.score, 6)) for s in item.top_k]) for item in value.items]


def test_the_whole_image_gets_one_classification_from_the_softmax(tmp_path: Path) -> None:
    """Logits become probabilities over every model class; ``top_k`` keeps the best ones."""
    block = make_block(tmp_path)
    assert labels(run_block(block)) == [(None, [("bus", 0.6)])]
    assert labels(run_block(block, top_k=3, min_score=0.2)) == [(None, [("bus", 0.6), ("truck", 0.3)])]


def test_a_class_marked_not_used_is_dropped_without_raising_the_others(tmp_path: Path) -> None:
    """The softmax covers all model classes, then ``None`` entries are left out."""
    block = make_block(tmp_path, class_set=("car", "truck", None))
    assert labels(run_block(block, top_k=3)) == [(None, [("truck", 0.3), ("car", 0.1)])]


def test_each_crop_is_classified_with_its_region_id(tmp_path: Path) -> None:
    """Crop -> Classify: one classification per crop, named by the crop's source region."""
    regions = DetectionsValue(
        items=(
            Detection(box=Box(20, 10, 120, 60), class_id="vehicle", region_id="r1"),
            Detection(box=Box(150, 0, 200, 50), class_id="vehicle", region_id="r2"),
        )
    )
    crop = Crop()
    crops = crop.run({"image": STORED, "detections": regions}, crop.parse_params({"pad_ratio": 0}), CONTEXT)
    assert isinstance(crops["crops"], CropsValue)
    out = run_block(make_block(tmp_path), crops=crops["crops"])
    assert labels(out) == [("r1", [("bus", 0.6)]), ("r2", [("bus", 0.6)])]
    assert run_block(make_block(tmp_path), crops=CropsValue()).items == ()


def test_an_empty_image_gives_no_classification(tmp_path: Path) -> None:
    """An empty image is not an error."""
    assert run_block(make_block(tmp_path), ImageValue()).items == ()


def test_probabilities_from_the_model_are_kept_and_metadata_sets_the_input(tmp_path: Path) -> None:
    """A model that already returns probabilities is not softmaxed; its metadata settings are read."""
    model = classifier_file(
        tmp_path, [0.2, 0.5, 0.3], metadata={"resize": "stretch", "mean": "[0.5, 0.5, 0.5]"}
    )
    out = run_block(make_block(tmp_path, model), top_k=2)
    assert labels(out) == [(None, [("truck", 0.5), ("bus", 0.3)])]


@pytest.mark.parametrize(
    ("model", "message"),
    [
        (
            ModelFile("x.onnx", "x" * 64, 32, 32, 3, "raw", "detection"),
            "is a detection model, not a classifier",
        ),
        (None, "model 'other' was not given to the worker"),
    ],
)
def test_a_missing_or_wrong_model_fails_the_node(
    tmp_path: Path, model: ModelFile | None, message: str
) -> None:
    """An unknown model or a detector is ``BLOCK_FAILED`` on the node."""
    block = make_block(tmp_path, model)
    params = {} if model is not None else {"model_id": "other"}
    with pytest.raises(WorkflowError, match=message) as caught:
        run_block(block, **params)
    assert caught.value.code is WorkflowErrorCode.BLOCK_FAILED and caught.value.node_id == "cls"


@pytest.mark.parametrize(
    ("options", "class_count", "message"),
    [
        ({"op_type": "NoSuchOperator"}, 3, "model_load_failed: the model cannot be loaded"),
        ({}, 4, "not a classifier output with 4 classes"),
    ],
)
def test_unusable_model_fails_the_node(
    tmp_path: Path, options: dict[str, Any], class_count: int, message: str
) -> None:
    """A model ONNX Runtime refuses, or whose output does not match its classes, is ``BLOCK_FAILED``."""
    model = replace(classifier_file(tmp_path, **options), class_count=class_count)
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
        """Record the input type and return equal logits.

        Args:
            names: Requested outputs (all).
            feeds: Input tensors by name.

        Returns:
            Three equal scores.
        """
        self.dtypes.append(feeds["images"].dtype)
        return [np.zeros((1, 3), dtype=np.float16)]


def test_float16_models_get_a_float16_tensor_and_a_session_without_metadata_works(tmp_path: Path) -> None:
    """The input tensor follows the session's declared input type; no metadata means the defaults."""
    session = Float16Session()
    model = ModelFile("unused.onnx", "f" * 64, 32, 32, 3, "class_scores", "classification")
    out = run_block(make_block(tmp_path, model, SessionCache(lambda path: session)))
    assert labels(out) == [(None, [("car", round(1 / 3, 6))])]
    assert session.dtypes == [np.dtype(np.float16)] and model_metadata(session) == {}
