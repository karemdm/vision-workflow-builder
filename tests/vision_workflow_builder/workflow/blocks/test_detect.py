"""Tests for vision_workflow_builder.workflow.blocks.detect."""

import pytest
from pydantic import ValidationError
from tests.fixtures.workflow.blocks import edge, make_catalog, node

from vision_workflow_builder.workflow.blocks import Detect, builtin_registry
from vision_workflow_builder.workflow.blocks.detect import (
    DetectParams,
    Window,
    detection_frames,
    frame_detections,
    frame_window,
    region_id,
)
from vision_workflow_builder.workflow.errors import WorkflowError, WorkflowErrorCode
from vision_workflow_builder.workflow.geometry import (
    Affine,
    Box,
    TransformChain,
    crop_step,
    hflip_step,
    resize_step,
)
from vision_workflow_builder.workflow.graph import Workflow
from vision_workflow_builder.workflow.planning import plan_workflow
from vision_workflow_builder.workflow.ports import (
    CropsValue,
    ImageRef,
    ImageValue,
    PortKind,
    PortValueBase,
    SubImage,
    TilesValue,
)
from vision_workflow_builder.workflow.spec import BlockCategory, BlockContext, BlockRef

BLOCK = Detect()
CONTEXT = BlockContext("det", class_set=frozenset({"car", "bus"}))
TILE = TransformChain((crop_step(100, 50),))
PICTURE = ImageRef(content_hash="i" * 64, width=200, height=100)
WHOLE = ImageValue(image=PICTURE)


def sub(width: int, height: int, *steps: Affine, region: str | None = None) -> SubImage:
    """Build a sub-image of ``PICTURE``.

    Args:
        width: Sub-image width.
        height: Sub-image height.
        *steps: Affine steps of its chain.
        region: Source region id (crops).

    Returns:
        The sub-image.
    """
    ref = ImageRef(content_hash=f"s{width}x{height}{len(steps)}", width=width, height=height)
    return SubImage(image=ref, transform=TransformChain(steps), source_region_id=region)


def detect_workflow(params: dict[str, object] | None = None) -> Workflow:
    """Build ``Input -> Detect`` with the class set ``car, bus``.

    Args:
        params: Detect parameters; model ``m`` by default.

    Returns:
        The workflow.
    """
    return Workflow(
        nodes=(
            node("in", "input@1"),
            node("det", "detect@1", {"model_id": "m"} if params is None else params, ("car", "bus")),
        ),
        edges=(edge("e1", "in.image", "det.image"),),
    )


def found(*entries: tuple[tuple[float, float, float, float], int, float]) -> list[tuple[Box, int, float]]:
    """Build model findings.

    Args:
        *entries: ``(corners, class index, score)``.

    Returns:
        The findings with ``Box`` values.
    """
    return [(Box(*corners), index, score) for corners, index, score in entries]


def detections(
    params: dict[str, object],
    *entries: tuple[tuple[float, float, float, float], int, float],
    class_ids: tuple[str | None, ...] = ("car", "bus"),
) -> list[tuple[str, str, float]]:
    """Run ``frame_detections`` on tile 2 and summarise the output.

    Args:
        params: Detect parameters.
        *entries: ``(corners, class index, score)``.
        class_ids: Class set of the node, ``None`` for a model class that is not used.

    Returns:
        ``(region id, class id, score)`` per detection.
    """
    out = frame_detections(
        found(*entries),
        frame=TILE,
        frame_index=2,
        class_ids=class_ids,
        params=DetectParams.model_validate(params),
        node_id="det",
    )
    assert all(item.transform == TILE for item in out)
    return [(str(item.region_id), item.class_id, item.score) for item in out]


def test_contract_and_registration() -> None:
    """Detect is a model slot with an image, optional tiles and crops, and one detections output."""
    spec = Detect.spec
    assert spec.ref == BlockRef("detect", 1) and spec.category is BlockCategory.MODEL and spec.class_slot
    assert [(port.name, port.kind, port.required) for port in spec.inputs] == [
        ("image", PortKind.IMAGE, True),
        ("tiles", PortKind.TILES, False),
        ("crops", PortKind.CROPS, False),
    ]
    assert [(port.name, port.kind) for port in spec.outputs] == [("detections", PortKind.DETECTIONS)]
    assert builtin_registry().get(spec.ref).spec is spec


@pytest.mark.parametrize(
    "raw",
    [
        {"x": 1},
        {"score_threshold": 1.5},
        {"iou_threshold": -0.1},
        {"max_detections": 0},
        {"model_id": "m" * 65},
    ],
)
def test_params_refuse_out_of_range_values(raw: dict[str, object]) -> None:
    """Unknown fields and values outside their range are refused."""
    with pytest.raises(ValidationError):
        BLOCK.parse_params(raw)


@pytest.mark.parametrize(
    ("raw", "messages", "keys"),
    [
        ({"model_id": "m"}, [], []),
        ({}, ["choose a model"], [{"param": "model_id", "rule": "model_required"}]),
        (
            {"model_id": "m", "classes": ["car", "truck", "person"]},
            ["class 'person' is not in the block's class set"],
            [{"param": "classes", "rule": "class_not_in_set"}],
        ),
    ],
)
def test_validation_needs_a_model_and_known_classes(
    raw: dict[str, object], messages: list[str], keys: list[dict[str, str]]
) -> None:
    """A missing model and a class outside the class set are block rule issues."""
    issues = BLOCK.validate(BLOCK.parse_params(raw), CONTEXT)
    assert [issue.message for issue in issues] == messages
    assert [issue.params for issue in issues] == keys
    assert all(issue.code is WorkflowErrorCode.BLOCK_RULE for issue in issues)


def test_output_classes_follow_the_class_filter() -> None:
    """Without ``classes`` the whole class set; with it, only those classes."""
    assert BLOCK.output_classes(BLOCK.parse_params({}), CONTEXT) == {"car", "bus"}
    assert BLOCK.output_classes(BLOCK.parse_params({"classes": ["bus"]}), CONTEXT) == {"bus"}


def test_pure_block_refuses_to_run() -> None:
    """Only the worker executor runs a model."""
    with pytest.raises(WorkflowError, match="runs only in a workflow worker") as caught:
        BLOCK.run({}, BLOCK.parse_params({"model_id": "m"}), CONTEXT)
    assert caught.value.code is WorkflowErrorCode.BLOCK_FAILED and caught.value.node_id == "det"


def test_region_ids_are_prefixed_by_node_and_tile() -> None:
    """``<node>-t<frame>-<n>``."""
    assert region_id("det", 3, 7) == "det-t3-7"


def test_frame_detections_sort_and_name_by_rank() -> None:
    """Best score first, then box, then class; ids follow the rank; the frame transform is kept."""
    out = detections(
        {},
        ((5, 5, 9, 9), 1, 0.5),
        ((0, 0, 4, 4), 0, 0.5),
        ((0, 0, 4, 4), 1, 0.5),
        ((1, 1, 3, 3), 0, 0.9),
    )
    assert out == [
        ("det-t2-0", "car", 0.9),
        ("det-t2-1", "bus", 0.5),
        ("det-t2-2", "car", 0.5),
        ("det-t2-3", "bus", 0.5),
    ]


def test_frame_detections_filter_and_clamp() -> None:
    """Scores under the threshold, other classes and unknown indexes go; scores are clamped; the cap holds."""
    entries = (
        ((0, 0, 4, 4), 0, 1.2),
        ((0, 0, 4, 4), 1, 0.6),
        ((0, 0, 4, 4), 5, 0.9),
        ((0, 0, 4, 4), -1, 0.9),
    )
    assert detections({}, *entries) == [("det-t2-0", "car", 1.0), ("det-t2-1", "bus", 0.6)]
    assert detections({"score_threshold": 0.7}, *entries) == [("det-t2-0", "car", 1.0)]
    assert detections({"classes": ["bus"]}, *entries) == [("det-t2-0", "bus", 0.6)]
    assert detections({"max_detections": 1}, *entries) == [("det-t2-0", "car", 1.0)]


def test_frame_detections_drop_the_classes_marked_not_used() -> None:
    """A model class mapped to ``None`` is dropped; the others keep their positions."""
    entries = (((0, 0, 4, 4), 0, 0.9), ((0, 0, 4, 4), 1, 0.8), ((0, 0, 4, 4), 2, 0.7))
    assert detections({}, *entries, class_ids=("car", None, "bus")) == [
        ("det-t2-0", "car", 0.9),
        ("det-t2-1", "bus", 0.7),
    ]


def test_model_version_enters_the_cache_key() -> None:
    """Another model file (version) or another model changes the Detect key; the same version keeps it."""
    workflow = detect_workflow()
    keys = [
        plan_workflow(
            workflow, builtin_registry(), make_catalog(), {"in": "item"}, {"det": version}
        ).cache_keys
        for version in ("v1", "v1", "v2")
    ]
    assert keys[0] == keys[1] and keys[0]["det"] != keys[2]["det"] and keys[0]["in"] == keys[2]["in"]
    other = plan_workflow(
        detect_workflow({"model_id": "n"}), builtin_registry(), make_catalog(), {"in": "item"}, {"det": "v1"}
    )
    assert other.cache_keys["det"] != keys[0]["det"]
    with pytest.raises(WorkflowError) as caught:
        plan_workflow(workflow, builtin_registry(), make_catalog(), {"in": "item"}, {})
    assert caught.value.code is WorkflowErrorCode.MISSING_MODEL_VERSION and caught.value.node_id == "det"


TILE_A = sub(100, 100, crop_step(0, 0))
TILE_B = sub(100, 100, crop_step(100, 0))
CROP = sub(40, 30, crop_step(20, 10), region="r1")


@pytest.mark.parametrize(
    ("inputs", "frames"),
    [
        ({"image": WHOLE}, [SubImage(image=PICTURE)]),
        ({"image": ImageValue()}, []),
        ({"image": WHOLE, "tiles": TilesValue()}, []),
        (
            {"image": WHOLE, "crops": CropsValue(items=(CROP,)), "tiles": TilesValue(items=(TILE_A, TILE_B))},
            [TILE_A, TILE_B, CROP],
        ),
    ],
)
def test_detection_frames(inputs: dict[str, PortValueBase], frames: list[SubImage]) -> None:
    """The whole image alone; tiles then crops once either is connected, even when empty."""
    assert list(detection_frames(inputs)) == frames


@pytest.mark.parametrize(
    ("image", "frame", "window"),
    [
        (WHOLE, SubImage(image=PICTURE), (0, 0, 200, 100)),
        (WHOLE, TILE_B, (100, 0, 200, 100)),
        (WHOLE, CROP, (20, 10, 60, 40)),
        (
            ImageValue(image=PICTURE, transform=TransformChain((crop_step(5, 5),))),
            sub(40, 30, crop_step(5, 5), crop_step(20, 10)),
            (20, 10, 60, 40),
        ),
        (WHOLE, sub(40, 30, crop_step(20.5, 10)), None),
        (WHOLE, sub(100, 50, resize_step(200, 100, 100, 50)), None),
        (WHOLE, sub(200, 100, hflip_step(200)), None),
        (WHOLE, sub(40, 30, crop_step(180, 0)), None),
        (WHOLE, sub(40, 30, crop_step(-1, 0)), None),
    ],
)
def test_frame_window(image: ImageValue, frame: SubImage, window: Window | None) -> None:
    """Whole-pixel shifts inside the image give a window; scales, flips, fractions and overflow do not."""
    assert frame_window(image, frame) == window
