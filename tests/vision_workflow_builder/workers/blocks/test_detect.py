"""Tests for vision_workflow_builder.workers.blocks.detect."""

from pathlib import Path
from typing import Any

import numpy as np
import pytest
from PIL import Image
from tests.fixtures.models.onnx_builder import detector_model
from tests.fixtures.workflow.blocks import node

from vision_workflow_builder.workers.blocks.detect import FLOAT16_INPUT, DetectRuntime, ModelFile, OnnxDetect
from vision_workflow_builder.workers.blocks.onnx_sessions import SessionCache
from vision_workflow_builder.workflow.errors import WorkflowError, WorkflowErrorCode
from vision_workflow_builder.workflow.geometry import TransformChain, crop_step
from vision_workflow_builder.workflow.graph import Workflow
from vision_workflow_builder.workflow.ports import DetectionsValue, ImageRef, ImageValue
from vision_workflow_builder.workflow.spec import BlockContext

IMAGE_HASH = "i" * 64
CONTEXT = BlockContext("det", class_set=frozenset({"person", "car"}))
ANCHORS = [
    (32, 32, 32, 16, 1, 0.9),  # canvas (16, 24, 48, 40) -> image (50, 25, 150, 75)
    (32, 32, 30, 16, 1, 0.8),  # overlaps the first one: removed by NMS
    (10, 10, 4, 4, 0, 0.6),  # in the top padding: no area left in the image
    (32, 40, 8, 8, 0, 0.5),  # canvas (28, 36, 36, 44) -> image (87.5, 62.5, 112.5, 87.5)
    (50, 30, 4, 4, 0, 0.1),  # under the score threshold
]


def write_model(folder: Path, **options: Any) -> ModelFile:
    """Write the synthetic two-class detector.

    Args:
        folder: Folder for the file.
        **options: Options of ``detector_model``.

    Returns:
        The model description given to the worker.
    """
    path = folder / "model.onnx"
    path.write_bytes(detector_model(ANCHORS, 2, **options))
    return ModelFile(str(path), "v" * 64, 64, 64, 2)


def make_block(
    tmp_path: Path, model: ModelFile | None = None, sessions: SessionCache | None = None
) -> OnnxDetect:
    """Build the executor with a 200 x 100 image and the model ``m``.

    Args:
        tmp_path: Temporary folder.
        model: Model ``m``; the synthetic detector by default.
        sessions: Session cache; a fresh one by default.

    Returns:
        The executor.
    """
    image = tmp_path / "image.png"
    Image.new("RGB", (200, 100), (40, 80, 120)).save(image)
    runtime = DetectRuntime(
        models={"m": model or write_model(tmp_path)},
        images={IMAGE_HASH: str(image)},
        class_sets={"det": ("person", "car")},
    )
    return OnnxDetect(runtime, SessionCache() if sessions is None else sessions)


def run_block(block: OnnxDetect, image: ImageValue | None = None, **params: object) -> DetectionsValue:
    """Run the executor on the stored image.

    Args:
        block: The executor.
        image: Input value; the whole stored image by default.
        **params: Parameters over ``model_id="m"``.

    Returns:
        The detections.
    """
    value = image or ImageValue(image=ImageRef(content_hash=IMAGE_HASH, width=200, height=100))
    out = block.run({"image": value}, block.parse_params({"model_id": "m", **params}), CONTEXT)["detections"]
    assert isinstance(out, DetectionsValue)
    return out


class FakeInput:
    """Input description of a fake session."""

    name = "images"
    type = FLOAT16_INPUT


class Float16Session:
    """Session with a float16 input that records the tensor it gets and finds nothing."""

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
        """Record the input type and return an empty head.

        Args:
            names: Requested outputs (all).
            feeds: Input tensors by name.

        Returns:
            A head with no anchor.
        """
        self.dtypes.append(feeds["images"].dtype)
        return [np.zeros((1, 6, 0), dtype=np.float16)]


def test_boxes_come_back_in_original_pixels(tmp_path: Path) -> None:
    """Letterbox, NMS, the padding and the threshold: two detections, best first, ids by frame."""
    out = run_block(make_block(tmp_path), score_threshold=0.3)
    assert [(item.class_id, item.region_id) for item in out.items] == [
        ("car", "det-t0-0"),
        ("person", "det-t0-1"),
    ]
    assert out.items[0].box.as_tuple() == pytest.approx((50, 25, 150, 75))
    assert out.items[1].box.as_tuple() == pytest.approx((87.5, 62.5, 112.5, 87.5))
    assert [item.score for item in out.items] == pytest.approx([0.9, 0.5])
    assert all(item.transform.is_identity for item in out.items)


def test_parameters_filter_the_detections(tmp_path: Path) -> None:
    """``classes`` and ``max_detections`` narrow what is kept; a loose IoU keeps the overlapping box."""
    block = make_block(tmp_path)
    assert [item.class_id for item in run_block(block, classes=["person"]).items] == ["person"]
    assert len(run_block(block, max_detections=1).items) == 1
    assert [item.score for item in run_block(block, iou_threshold=1.0).items] == pytest.approx(
        [0.9, 0.8, 0.5]
    )


def test_empty_image_gives_no_detections(tmp_path: Path) -> None:
    """An empty input is not an error."""
    assert run_block(make_block(tmp_path), ImageValue()).items == ()


@pytest.mark.parametrize(
    ("image", "params", "message"),
    [
        (None, {"model_id": "other"}, "model 'other' was not given to the worker"),
        (
            ImageValue(image=ImageRef(content_hash="unknown", width=200, height=100)),
            {},
            "can only read a whole stored image",
        ),
        (
            ImageValue(
                image=ImageRef(content_hash=IMAGE_HASH, width=200, height=100),
                transform=TransformChain((crop_step(10, 10),)),
            ),
            {},
            "can only read a whole stored image",
        ),
    ],
)
def test_missing_model_or_pixels_fail_the_node(
    tmp_path: Path, image: ImageValue | None, params: dict[str, object], message: str
) -> None:
    """An unknown model, an unknown item or a transformed image is ``BLOCK_FAILED`` on the node."""
    with pytest.raises(WorkflowError, match=message) as caught:
        run_block(make_block(tmp_path), image, **params)
    assert caught.value.code is WorkflowErrorCode.BLOCK_FAILED and caught.value.node_id == "det"


@pytest.mark.parametrize(
    ("options", "class_count", "message"),
    [
        ({"op_type": "NoSuchOperator"}, 2, "model_load_failed: the model cannot be loaded"),
        ({}, 3, "not a YOLO detection head with 3 classes"),
    ],
)
def test_unusable_model_fails_the_node(
    tmp_path: Path, options: dict[str, Any], class_count: int, message: str
) -> None:
    """A model ONNX Runtime refuses, or whose head does not match its classes, is ``BLOCK_FAILED``."""
    written = write_model(tmp_path, **options)
    model = ModelFile(written.path, written.version, 64, 64, class_count)
    with pytest.raises(WorkflowError, match=message) as caught:
        run_block(make_block(tmp_path, model))
    assert caught.value.code is WorkflowErrorCode.BLOCK_FAILED


def test_float16_models_get_a_float16_tensor(tmp_path: Path) -> None:
    """The input tensor follows the session's declared input type."""
    session = Float16Session()
    model = ModelFile("unused.onnx", "f" * 64, 64, 64, 2)
    out = run_block(make_block(tmp_path, model, SessionCache(lambda path: session)))
    assert out.items == () and session.dtypes == [np.dtype(np.float16)]


def test_runtime_from_worker_params() -> None:
    """Models, item images and ordered class sets are read; a malformed model entry is refused."""
    workflow = Workflow(nodes=(node("det", "detect@1", {"model_id": "m"}, ("car", "bus")),), edges=())
    entry = {"path": "m.onnx", "version": "v", "input_width": 640, "input_height": "480", "class_count": 2}
    params = {
        "models": {"m": entry},
        "items": [{"item_id": "a", "content_hash": "h", "path": "a.png"}, {"item_id": "b"}, "x"],
    }
    runtime = DetectRuntime.from_params(params, workflow)
    assert runtime.models == {"m": ModelFile("m.onnx", "v", 640, 480, 2)}
    assert runtime.images == {"h": "a.png"} and runtime.class_sets == {"det": ("car", "bus")}
    assert DetectRuntime.from_params({}, Workflow(nodes=(), edges=())) == DetectRuntime()
    for broken in ({"path": "m.onnx"}, entry | {"class_count": "two"}, None):
        with pytest.raises(ValueError, match="invalid model entry 'm'"):
            DetectRuntime.from_params({"models": {"m": broken}}, workflow)
