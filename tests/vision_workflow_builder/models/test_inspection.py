"""Tests for vision_workflow_builder.models.inspection."""

from typing import Any

import pytest
from tests.fixtures.models.onnx_builder import (
    classifier_model,
    detector_model,
    end_to_end_model,
    segmenter_model,
    zero_shot_model,
)

from vision_workflow_builder.models.errors import ModelError
from vision_workflow_builder.models.inspection import ModelFacts, inspect_model
from vision_workflow_builder.models.onnx_header import OnnxHeader, TensorInfo, read_onnx_header

ANCHORS = [(32, 32, 32, 16, 1, 0.9)]
NAMES = "{0: 'person', 1: 'car'}"


def header_of(**options: Any) -> OnnxHeader:
    """Build a two-class detector and read its header.

    Args:
        **options: Options of ``detector_model``.

    Returns:
        The header.
    """
    return read_onnx_header(detector_model(ANCHORS, 2, **options))


@pytest.mark.parametrize(
    ("options", "given", "expected"),
    [
        ({"metadata": {"names": NAMES}}, None, ModelFacts(64, 64, ("person", "car"))),
        (
            {"metadata": {"names": "['person', 'car']"}},
            [" person", "car "],
            ModelFacts(64, 64, ("person", "car")),
        ),
        ({}, ["a", "b"], ModelFacts(64, 64, ("a", "b"))),
        (
            {"input_dims": (1, 3, "h", "w"), "metadata": {"imgsz": "[320, 480]", "task": "detect"}},
            ["a", "b"],
            ModelFacts(480, 320, ("a", "b")),
        ),
        (
            {"input_dims": ("n", 3, 96, None), "metadata": {"imgsz": "640"}},
            ["a", "b"],
            ModelFacts(640, 96, ("a", "b")),
        ),
        ({"output_dims": (1, "c", "n")}, ["a", "b"], ModelFacts(64, 64, ("a", "b"))),
        ({"output_dims": (1, 8400, 6)}, ["a", "b"], ModelFacts(64, 64, ("a", "b"))),
        ({"output_dims": (1, 6, 300)}, ["a", "b"], ModelFacts(64, 64, ("a", "b"))),
        ({"output_dims": (1, 300, 6)}, ["a", "b"], ModelFacts(64, 64, ("a", "b"), "end_to_end")),
        (
            {"output_dims": (1, 1000, 6)},
            ["a", "b", "c"],
            ModelFacts(64, 64, ("a", "b", "c"), "end_to_end"),
        ),
        ({"output_dims": (1, 1001, 6)}, ["a", "b"], ModelFacts(64, 64, ("a", "b"))),
        ({"input_dims": (1, "c", 64, 64)}, ["a", "b"], ModelFacts(64, 64, ("a", "b"))),
    ],
)
def test_detectors_are_read(options: dict[str, Any], given: list[str] | None, expected: ModelFacts) -> None:
    """Size from fixed dims or ``imgsz``; names from metadata (a dict or a list) or the request."""
    assert inspect_model(header_of(**options), given) == expected


def test_unknown_output_rank_is_accepted() -> None:
    """An output without a declared shape is checked only when the worker runs it."""
    header = header_of()
    header = OnnxHeader(**{**header.__dict__, "outputs": (TensorInfo("out", 1, None),)})
    assert inspect_model(header, ["a", "b"]).class_names == ("a", "b")


@pytest.mark.parametrize(
    ("options", "given", "code", "message"),
    [
        ({"external": True}, ["a", "b"], "model_invalid", "separate files"),
        ({"metadata": {"task": "pose"}}, ["a", "b"], "model_task_unsupported", "'pose'"),
        ({"metadata": {"task": "segment"}}, ["a", "b"], "model_task_unsupported", "instance segmentation"),
        ({"input_dims": (1, 3, 64)}, ["a", "b"], "model_invalid", "float image tensor"),
        ({"input_dims": None}, ["a", "b"], "model_invalid", "float image tensor"),
        ({"input_dims": (1, 1, 64, 64)}, ["a", "b"], "model_invalid", "1 channels"),
        ({"input_dims": (1, 3, "h", "w")}, ["a", "b"], "model_invalid", "input size"),
        (
            {"input_dims": (1, 3, "h", "w"), "metadata": {"imgsz": "[1, 2, 3]"}},
            ["a", "b"],
            "model_invalid",
            "input size",
        ),
        (
            {"input_dims": (1, 3, "h", "w"), "metadata": {"imgsz": "True"}},
            ["a", "b"],
            "model_invalid",
            "input size",
        ),
        ({"input_dims": (1, 3, 9000, 64)}, ["a", "b"], "model_invalid", "input size"),
        (
            {"input_dims": (1, 3, "h", "w"), "metadata": {"imgsz": "oops("}},
            ["a", "b"],
            "model_invalid",
            "imgsz",
        ),
        ({}, None, "model_classes_missing", "class_names"),
        ({"metadata": {"names": NAMES}}, ["car", "person"], "model_classes_conflict", "differ"),
        ({"metadata": {"names": "{1: 'a', 2: 'b'}"}}, None, "model_invalid", "indexes"),
        ({"metadata": {"names": "'a'"}}, None, "model_invalid", "not a list"),
        ({}, [], "validation_error", "between 1"),
        ({}, ["a", " "], "validation_error", "1 to 200"),
        ({}, ["a", "x" * 201], "validation_error", "1 to 200"),
        ({"output_dims": (1, 6)}, ["a", "b"], "model_output_unsupported", "without a batch"),
        ({"output_dims": (300, 6)}, ["a", "b"], "model_output_unsupported", "without a batch"),
        ({"output_dims": (2000, 6)}, ["a", "b"], "model_invalid", "rank 2"),
        ({"output_dims": (6,)}, ["a", "b"], "model_invalid", "rank 1"),
        ({"output_dims": (1, 7, 9)}, ["a", "b"], "model_invalid", "2 class scores"),
    ],
)
def test_unusable_models_are_refused(
    options: dict[str, Any], given: list[str] | None, code: str, message: str
) -> None:
    """Every refusal has a stable code and says what is wrong."""
    with pytest.raises(ModelError, match=message) as refused:
        inspect_model(header_of(**options), given)
    assert refused.value.code == code


def test_models_need_one_input_and_an_output() -> None:
    """No input, two inputs or no output are refused."""
    header = header_of()
    image = header.inputs[0]
    for inputs, outputs, message in (
        ((), header.outputs, "has 0"),
        ((image, image), header.outputs, "has 2"),
        ((image,), (), "no output"),
    ):
        changed = OnnxHeader(**{**header.__dict__, "inputs": inputs, "outputs": outputs})
        with pytest.raises(ModelError, match=message):
            inspect_model(changed, ["a", "b"])


def test_an_end_to_end_model_is_classified_from_its_header() -> None:
    """A real ``[1, N, 6]`` model file is read as an end-to-end head; a raw one stays raw."""
    rows = [(10, 10, 30, 30, 0.9, 1)]
    end_to_end = read_onnx_header(end_to_end_model(rows))
    assert inspect_model(end_to_end, ["a", "b"]).head == "end_to_end"
    assert inspect_model(header_of(), ["a", "b"]).head == "raw"


def classifier_header(**options: Any) -> OnnxHeader:
    """Build a two-class classifier and read its header.

    Args:
        **options: Options of ``classifier_model``.

    Returns:
        The header.
    """
    return read_onnx_header(classifier_model([0.3, 0.7], **options))


CLASSIFIER = ModelFacts(64, 64, ("a", "b"), "class_scores", "classification")


@pytest.mark.parametrize(
    "options",
    [
        {},
        {"output_dims": ("n", 2)},
        {"output_dims": (1, "classes")},
        {"output_dims": (1, 2), "metadata": {"task": "classify"}},
        {"output_dims": (4, 2), "metadata": {"task": "classify"}},
        {"output_dims": None, "metadata": {"task": "classify"}},
    ],
)
def test_classifiers_are_read(options: dict[str, Any]) -> None:
    """A ``[1, classes]`` output without a task, or any rank-2 output of a ``classify`` model."""
    assert inspect_model(classifier_header(**options), ["a", "b"]) == CLASSIFIER


@pytest.mark.parametrize(
    ("options", "message"),
    [
        ({"output_dims": (1, 3), "metadata": {"task": "classify"}}, "does not hold 2 class scores"),
        ({"output_dims": (1, 2, 1), "metadata": {"task": "classify"}}, "rank 3, a classifier output"),
    ],
)
def test_unusable_classifiers_are_refused(options: dict[str, Any], message: str) -> None:
    """A ``classify`` model needs a rank-2 output with one score per class."""
    with pytest.raises(ModelError, match=message) as refused:
        inspect_model(classifier_header(**options), ["a", "b"])
    assert refused.value.code == "model_invalid"


@pytest.mark.parametrize("task", ["classify", "segment"])
def test_a_classify_or_segment_model_without_outputs_is_refused(task: str) -> None:
    """The classifier and segmenter rules also need an output."""
    header = classifier_header(metadata={"task": task})
    with pytest.raises(ModelError, match="no output"):
        inspect_model(OnnxHeader(**{**header.__dict__, "outputs": ()}), ["a", "b"])


def segmenter_header(**options: Any) -> OnnxHeader:
    """Build a two-class segmenter with an ``8 x 8`` grid and read its header.

    Args:
        **options: Options of ``segmenter_model``.

    Returns:
        The header.
    """
    return read_onnx_header(segmenter_model([[[0.0] * 8] * 8] * 2, **options))


SEGMENTER = ModelFacts(64, 64, ("a", "b"), "class_map", "semantic_segmentation")


@pytest.mark.parametrize(
    "options",
    [
        {},
        {"output_dims": ("n", "classes", "h", "w")},
        {"output_dims": (1, 2, 64, 64), "metadata": {"task": "segment"}},
        {"output_dims": None, "metadata": {"task": "segment"}},
    ],
)
def test_semantic_segmenters_are_read(options: dict[str, Any]) -> None:
    """A rank-4 output without a task, or a ``segment`` model whose output is not a YOLO-seg head."""
    assert inspect_model(segmenter_header(**options), ["a", "b"]) == SEGMENTER


@pytest.mark.parametrize(
    ("options", "message"),
    [
        ({"output_dims": (1, 3, 8, 8)}, "does not hold 2 class scores per pixel"),
        ({"output_dims": (2, 2, 8, 8)}, "does not hold 2 class scores per pixel"),
        ({"output_dims": (1, 2), "metadata": {"task": "segment"}}, "rank 2, a segmentation output"),
    ],
)
def test_unusable_segmenters_are_refused(options: dict[str, Any], message: str) -> None:
    """A segmenter needs one image and one score per class for each pixel."""
    with pytest.raises(ModelError, match=message) as refused:
        inspect_model(segmenter_header(**options), ["a", "b"])
    assert refused.value.code == "model_invalid"


ZERO_SHOT = ModelFacts(64, 64, ("cat", "dog"), "text_queries", "zero_shot_detection")
OWL_LOGITS = [[1.0, -1.0], [0.0, 2.0]]
OWL_BOXES = [[0.5, 0.5, 0.2, 0.2], [0.2, 0.2, 0.1, 0.1]]


@pytest.mark.parametrize(
    ("options", "given"),
    [
        ({"vocabulary": ["cat", "dog"]}, None),
        ({}, ["cat", "dog"]),
        ({"vocabulary": ["cat", "dog"], "output_dims": {"logits": None, "pred_boxes": (1, "n", 4)}}, None),
    ],
)
def test_zero_shot_detectors_are_read(options: dict[str, Any], given: list[str] | None) -> None:
    """A ``zero_shot_detect`` model with logits and boxes; its vocabulary comes from metadata or import."""
    header = read_onnx_header(zero_shot_model(OWL_LOGITS, OWL_BOXES, **options))
    assert inspect_model(header, given) == ZERO_SHOT


@pytest.mark.parametrize(
    ("options", "message"),
    [
        ({"input_dims": (1, 3, 64, 32)}, "square input, this one is 32x64"),
        ({"output_names": ("scores", "pred_boxes")}, "'logits' and 'pred_boxes'; no 'logits'"),
        ({"output_dims": {"logits": (1, 2, 3)}}, r"'logits' \[1, 2, 3\] is not \[batch, boxes, 2\]"),
        ({"output_dims": {"pred_boxes": (2, 4)}}, r"'pred_boxes' \[2, 4\] is not \[batch, boxes, 4\]"),
    ],
)
def test_unusable_zero_shot_detectors_are_refused(options: dict[str, Any], message: str) -> None:
    """A zero-shot detector needs a square input and logits matching its vocabulary next to 4-value boxes."""
    header = read_onnx_header(zero_shot_model(OWL_LOGITS, OWL_BOXES, vocabulary=["cat", "dog"], **options))
    with pytest.raises(ModelError, match=message) as refused:
        inspect_model(header, None)
    assert refused.value.code == "model_invalid"
