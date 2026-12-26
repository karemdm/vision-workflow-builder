"""Tests for vision_workflow_builder.workers.blocks.detect."""

from pathlib import Path
from typing import Any

import numpy as np
import pytest
from PIL import Image
from tests.fixtures.models.onnx_builder import detector_model, end_to_end_model
from tests.fixtures.workers.photos import write_oriented_jpeg
from tests.fixtures.workflow.blocks import node

from vision_workflow_builder.workers.blocks.detect import FLOAT16_INPUT, DetectRuntime, ModelFile, OnnxDetect
from vision_workflow_builder.workers.blocks.onnx_sessions import SessionCache
from vision_workflow_builder.workflow.blocks.crop import Crop
from vision_workflow_builder.workflow.errors import WorkflowError, WorkflowErrorCode
from vision_workflow_builder.workflow.geometry import Box, TransformChain, crop_step
from vision_workflow_builder.workflow.graph import Workflow
from vision_workflow_builder.workflow.ports import (
    Detection,
    DetectionsValue,
    ImageRef,
    ImageValue,
    PortValueBase,
    SubImage,
    TilesValue,
)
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
    tmp_path: Path,
    model: ModelFile | None = None,
    sessions: SessionCache | None = None,
    class_set: tuple[str | None, ...] = ("person", "car"),
) -> OnnxDetect:
    """Build the executor with a 200 x 100 image and the model ``m``.

    Args:
        tmp_path: Temporary folder.
        model: Model ``m``; the synthetic detector by default.
        sessions: Session cache; a fresh one by default.
        class_set: Class set of the node ``det``.

    Returns:
        The executor.
    """
    image = tmp_path / "image.png"
    Image.new("RGB", (200, 100), (40, 80, 120)).save(image)
    runtime = DetectRuntime(
        models={"m": model or write_model(tmp_path)},
        images={IMAGE_HASH: str(image)},
        class_sets={"det": class_set},
    )
    return OnnxDetect(runtime, SessionCache() if sessions is None else sessions)


STORED = ImageValue(image=ImageRef(content_hash=IMAGE_HASH, width=200, height=100))


def run_block(
    block: OnnxDetect,
    image: ImageValue | None = None,
    frames: dict[str, PortValueBase] | None = None,
    **params: object,
) -> DetectionsValue:
    """Run the executor on the stored image.

    Args:
        block: The executor.
        image: Input value; the whole stored image by default.
        frames: Optional ``tiles`` and ``crops`` inputs.
        **params: Parameters over ``model_id="m"``.

    Returns:
        The detections.
    """
    inputs = {"image": image or STORED, **(frames or {})}
    out = block.run(inputs, block.parse_params({"model_id": "m", **params}), CONTEXT)["detections"]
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


def test_model_classes_marked_not_used_are_dropped(tmp_path: Path) -> None:
    """A ``None`` entry of the class set drops that model class, also before the limit."""
    block = make_block(tmp_path, class_set=(None, "car"))
    assert [item.class_id for item in run_block(block, score_threshold=0.3).items] == ["car"]
    assert len(run_block(block, max_detections=1, iou_threshold=1.0, score_threshold=0.3).items) == 1


def test_class_filters_run_before_the_limit(tmp_path: Path) -> None:
    """Two better boxes of an unwanted class do not use up ``max_detections``."""
    path = tmp_path / "model.onnx"
    path.write_bytes(
        detector_model(
            [(10, 32, 8, 8, 0, 0.9), (30, 32, 8, 8, 0, 0.8), (50, 32, 8, 8, 1, 0.7)],
            2,
        )
    )
    block = make_block(tmp_path, ModelFile(str(path), "w" * 64, 64, 64, 2))
    out = run_block(block, classes=["car"], max_detections=2, score_threshold=0.3)
    assert [(item.class_id, item.score) for item in out.items] == [("car", pytest.approx(0.7))]


def test_the_image_is_read_with_its_exif_orientation(tmp_path: Path) -> None:
    """A 200 x 100 raw photo with orientation 6 is a 100 x 200 image: Detect sees and reports that."""
    block = make_block(tmp_path)
    write_oriented_jpeg(tmp_path / "image.png", (200, 100), 6)
    oriented = ImageValue(image=ImageRef(content_hash=IMAGE_HASH, width=100, height=200))
    assert block.frame_image(oriented, "det").size == (100, 200)
    out = run_block(block, oriented, score_threshold=0.85)
    assert out.items[0].box.as_tuple() == pytest.approx((0, 75, 100, 125))


@pytest.mark.parametrize(
    ("image", "frames"),
    [(ImageValue(), None), (None, {"tiles": TilesValue()})],
)
def test_empty_image_or_no_frame_gives_no_detections(
    tmp_path: Path, image: ImageValue | None, frames: dict[str, PortValueBase] | None
) -> None:
    """An empty image, or connected tiles without any tile, is not an error."""
    assert run_block(make_block(tmp_path), image, frames).items == ()


def test_crops_from_the_crop_block_are_detected_in_their_windows(tmp_path: Path) -> None:
    """Crop -> Detect: each crop is cut from the image; boxes stay in crop pixels with the crop's chain."""
    regions = DetectionsValue(
        items=(
            Detection(box=Box(20, 10, 120, 60), class_id="person", region_id="r1"),
            Detection(box=Box(150, 0, 200, 50), class_id="person", region_id="r2"),
        )
    )
    crop = Crop()
    crops = crop.run({"image": STORED, "detections": regions}, crop.parse_params({"pad_ratio": 0}), CONTEXT)
    out = run_block(make_block(tmp_path), frames={"crops": crops["crops"]}, score_threshold=0.7)
    assert [(item.class_id, item.region_id) for item in out.items] == [
        ("car", "det-t0-0"),
        ("car", "det-t1-0"),
    ]
    assert [item.transform for item in out.items] == [
        TransformChain((crop_step(20, 10),)),
        TransformChain((crop_step(150, 0),)),
    ]
    assert out.items[0].box.as_tuple() == pytest.approx((25, 12.5, 75, 37.5))
    full = [item.transform.box_to_original(item.box) for item in out.items]
    assert [box.as_tuple() for box in full if box is not None] == [
        pytest.approx((45, 22.5, 95, 47.5)),
        pytest.approx((162.5, 18.75, 187.5, 31.25)),
    ]


HALF_PIXEL_TILE = SubImage(
    image=ImageRef(content_hash="t" * 64, width=50, height=50),
    transform=TransformChain((crop_step(10.5, 0),)),
)


@pytest.mark.parametrize(
    ("image", "frames", "params", "message"),
    [
        (None, None, {"model_id": "other"}, "model 'other' was not given to the worker"),
        (
            ImageValue(image=ImageRef(content_hash="unknown", width=200, height=100)),
            None,
            {},
            "can only read a whole stored image",
        ),
        (
            ImageValue(
                image=ImageRef(content_hash=IMAGE_HASH, width=200, height=100),
                transform=TransformChain((crop_step(10, 10),)),
            ),
            None,
            {},
            "can only read a whole stored image",
        ),
        (
            None,
            {"tiles": TilesValue(items=(HALF_PIXEL_TILE,))},
            {},
            "can only read a tile or crop cut from its image by whole pixels",
        ),
    ],
)
def test_missing_model_or_pixels_fail_the_node(
    tmp_path: Path,
    image: ImageValue | None,
    frames: dict[str, PortValueBase] | None,
    params: dict[str, object],
    message: str,
) -> None:
    """An unknown model or item, a transformed image or a frame off the pixel grid is ``BLOCK_FAILED``."""
    with pytest.raises(WorkflowError, match=message) as caught:
        run_block(make_block(tmp_path), image, frames, **params)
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
    assert (
        DetectRuntime.from_params({"models": {"m": entry | {"head": "end_to_end"}}}, workflow)
        .models["m"]
        .head
        == "end_to_end"
    )
    assert runtime.images == {"h": "a.png"} and runtime.class_sets == {"det": ("car", "bus")}
    skipped = Workflow(nodes=(node("det", "detect@1", {"model_id": "m"}, ("car", None)),), edges=())
    assert DetectRuntime.from_params(params, skipped).class_sets == {"det": ("car", None)}
    assert DetectRuntime.from_params({}, Workflow(nodes=(), edges=())) == DetectRuntime()
    for broken in ({"path": "m.onnx"}, entry | {"class_count": "two"}, None):
        with pytest.raises(ValueError, match="invalid model entry 'm'"):
            DetectRuntime.from_params({"models": {"m": broken}}, workflow)


END_TO_END_ROWS = [
    (16, 24, 48, 40, 0.9, 1),  # canvas box -> image (50, 25, 150, 75)
    (16, 24, 48, 39, 0.8, 1),  # overlaps the first one: kept, there is no NMS here
    (5, 5, 9, 9, 0.6, 0),  # in the top padding: no area left in the image
    (28, 36, 36, 44, 0.5, 0),  # canvas box -> image (87.5, 62.5, 112.5, 87.5)
    (50, 30, 54, 34, 0.1, 0),  # under the score threshold
    (0, 0, 0, 0, 0, 0),  # padding row of the head
]


def end_to_end_block(tmp_path: Path) -> OnnxDetect:
    """Build the executor with an end-to-end model ``m``.

    Args:
        tmp_path: Temporary folder.

    Returns:
        The executor.
    """
    path = tmp_path / "e2e.onnx"
    path.write_bytes(end_to_end_model(END_TO_END_ROWS))
    return make_block(tmp_path, ModelFile(str(path), "e" * 64, 64, 64, 2, "end_to_end"))


def test_end_to_end_heads_are_decoded_without_nms(tmp_path: Path) -> None:
    """Score threshold, padding, unletterbox and best-first order apply; the overlapping box is kept."""
    out = run_block(end_to_end_block(tmp_path), score_threshold=0.3)
    assert [(item.class_id, item.score) for item in out.items] == [
        ("car", pytest.approx(0.9)),
        ("car", pytest.approx(0.8)),
        ("person", pytest.approx(0.5)),
    ]
    assert out.items[0].box.as_tuple() == pytest.approx((50, 25, 150, 75))
    assert out.items[2].box.as_tuple() == pytest.approx((87.5, 62.5, 112.5, 87.5))


def test_end_to_end_heads_honour_the_class_filter_and_the_limit(tmp_path: Path) -> None:
    """Classes are filtered before ``max_detections``; the limit then keeps the best boxes."""
    block = end_to_end_block(tmp_path)
    assert [item.class_id for item in run_block(block, classes=["person"], max_detections=2).items] == [
        "person"
    ]
    assert [item.score for item in run_block(block, max_detections=2).items] == pytest.approx([0.9, 0.8])


def test_an_end_to_end_model_run_as_raw_or_the_reverse_fails_the_node(tmp_path: Path) -> None:
    """A head that does not match the stored head kind is ``BLOCK_FAILED``, not a wrong decode."""
    written = write_model(tmp_path)
    as_end_to_end = ModelFile(written.path, written.version, 64, 64, 2, "end_to_end")
    with pytest.raises(WorkflowError, match="not an end-to-end detection head"):
        run_block(make_block(tmp_path, as_end_to_end))
    path = tmp_path / "e2e.onnx"
    path.write_bytes(end_to_end_model([(0, 0, 4, 4, 0.9, 5)]))
    wrong_classes = ModelFile(str(path), "c" * 64, 64, 64, 2, "end_to_end")
    with pytest.raises(WorkflowError, match="outside the 2 model classes"):
        run_block(make_block(tmp_path, wrong_classes))
