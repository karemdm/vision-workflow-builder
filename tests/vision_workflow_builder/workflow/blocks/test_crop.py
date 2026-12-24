"""Tests for vision_workflow_builder.workflow.blocks.crop."""

import pytest
from tests.fixtures.workflow.detections import CONTEXT, det, value

from vision_workflow_builder.workflow.blocks.crop import Crop
from vision_workflow_builder.workflow.geometry import (
    IDENTITY_CHAIN,
    Box,
    crop_step,
    resize_step,
)
from vision_workflow_builder.workflow.ports import (
    CropsValue,
    Detection,
    DetectionsValue,
    ImageRef,
    ImageValue,
    SubImage,
)

BLOCK = Crop()
IMAGE = ImageValue(image=ImageRef(content_hash="img", width=100, height=80))


def crops(detections: DetectionsValue, image: ImageValue = IMAGE, **params: object) -> tuple[SubImage, ...]:
    """Run the block and return its crops."""
    out = BLOCK.run({"image": image, "detections": detections}, BLOCK.parse_params(params), CONTEXT)["crops"]
    assert isinstance(out, CropsValue)
    return out.items


def window(item: SubImage) -> tuple[int, int, int, int]:
    """Read the window of a crop from its chain (offset) and size."""
    offset_x, offset_y = -item.transform.steps[-1].c, -item.transform.steps[-1].f
    return int(offset_x), int(offset_y), int(offset_x) + item.image.width, int(offset_y) + item.image.height


@pytest.mark.parametrize(
    ("box", "params", "expected"),
    [
        ((20, 20, 40, 30), {"pad_ratio": 0.0}, (20, 20, 40, 30)),
        ((20, 20, 40, 30), {"pad_ratio": 0.1}, (18, 19, 42, 31)),
        ((20, 20, 40, 30), {"pad_ratio": 0.0, "pad_pixels": 5}, (15, 15, 45, 35)),
        ((20, 20, 40, 30), {"pad_ratio": 0.5, "pad_pixels": 2}, (8, 13, 52, 37)),
        ((20.4, 20.4, 39.6, 29.6), {"pad_ratio": 0.0}, (20, 20, 40, 30)),
        ((2, 2, 30, 20), {"pad_ratio": 0.5}, (0, 0, 44, 29)),
        ((80, 60, 99, 79), {"pad_ratio": 0.5}, (70, 50, 100, 80)),
    ],
)
def test_padding_grows_the_box_and_is_clipped_to_the_image(
    box: tuple[float, float, float, float], params: dict[str, float], expected: tuple[int, int, int, int]
) -> None:
    """Ratio and pixel padding add up on every side; the window is rounded outwards and clipped."""
    (item,) = crops(value(det(box, region="r")), **params)
    assert window(item) == expected
    assert (item.image.width, item.image.height) == (expected[2] - expected[0], expected[3] - expected[1])


@pytest.mark.parametrize(
    ("box", "params", "expected"),
    [
        ((20, 20, 40, 30), {"pad_ratio": 0.0, "square": True}, (20, 15, 40, 35)),
        ((50, 20, 60, 50), {"pad_ratio": 0.0, "square": True}, (40, 20, 70, 50)),
        ((20, 20, 40, 30), {"pad_ratio": 0.5, "square": True}, (10, 5, 50, 45)),
        ((0, 0, 20, 10), {"pad_ratio": 0.0, "square": True}, (0, 0, 20, 20)),
        ((80, 60, 100, 70), {"pad_ratio": 0.0, "square": True}, (80, 55, 100, 75)),
        ((85, 70, 100, 80), {"pad_ratio": 0.0, "square": True}, (85, 65, 100, 80)),
        ((0, 30, 90, 40), {"pad_ratio": 0.0, "square": True}, (0, 0, 90, 80)),
    ],
)
def test_square_keeps_the_side_by_shifting_inside_the_image(
    box: tuple[float, float, float, float], params: dict[str, object], expected: tuple[int, int, int, int]
) -> None:
    """A square window slides back inside the image at a border; it is clipped only when too big."""
    (item,) = crops(value(det(box, region="r")), **params)
    assert window(item) == expected


def test_each_crop_links_back_and_carries_its_transform() -> None:
    """The crop keeps the region id, a virtual image hash, and the image chain plus the offset."""
    framed = ImageValue(
        image=ImageRef(content_hash="img", width=50, height=40),
        transform=IDENTITY_CHAIN.then(resize_step(100, 80, 50, 40)),
    )
    first = Detection(box=Box(20, 20, 40, 30), class_id="car", region_id="a", transform=framed.transform)
    items = crops(value(first), framed, pad_ratio=0.0)
    assert [item.source_region_id for item in items] == ["a"]
    assert items[0].image.content_hash == "img:crop:20,20,40,30"
    assert items[0].transform == framed.transform.then(crop_step(20, 20))


def test_boxes_in_another_frame_are_mapped_through_the_original_image() -> None:
    """A tile detection and the same box in the original frame give the same crop."""
    tile = IDENTITY_CHAIN.then(crop_step(30, 10))
    from_tile = Detection(box=Box(10, 10, 30, 20), class_id="car", region_id="t", transform=tile)
    plain = det((40, 20, 60, 30), region="p")
    first, second = crops(value(from_tile, plain), pad_ratio=0.0)
    assert window(first) == window(second) == (40, 20, 60, 30)


def test_outside_detections_are_skipped_and_id_less_ones_get_an_id() -> None:
    """No area inside the image gives no crop; a detection without an id is cropped with a derived one."""
    found = value(
        det((10, 10, 20, 20), region="a"),
        det((10, 10, 20, 20), region=None),
        det((200, 200, 210, 210), region="far"),
        det((5, 5, 15, 15), region="b"),
    )
    ids = [item.source_region_id for item in crops(found, pad_ratio=0.0)]
    assert ids[0] == "a" and ids[2] == "b"
    assert ids[1] is not None and ids[1].startswith("r-")
    assert len(ids) == 3


def test_a_box_outside_the_image_is_not_cropped_even_when_padding_reaches_in() -> None:
    """Padding grows a real object, it does not bring back a box that lies outside the image."""
    found = value(det((102, 10, 112, 20), region="outside"), det((95, 10, 105, 20), region="edge"))
    assert [item.source_region_id for item in crops(found, pad_ratio=0.0, pad_pixels=5)] == ["edge"]


def test_empty_inputs_give_no_crops() -> None:
    """No detections, or an image value without an image, gives an empty crops value."""
    assert crops(value()) == ()
    assert crops(value(det(region="a")), ImageValue()) == ()


@pytest.mark.parametrize(
    "params", [{"pad_ratio": -0.1}, {"pad_pixels": -1}, {"pad_ratio": float("nan")}, {"extra": 1}]
)
def test_invalid_parameters_are_refused(params: dict[str, object]) -> None:
    """Padding cannot be negative or not a number and unknown parameters are refused."""
    with pytest.raises(ValueError):
        BLOCK.parse_params(params)  # type: ignore[arg-type]
