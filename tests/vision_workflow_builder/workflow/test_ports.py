"""Tests for vision_workflow_builder.workflow.ports."""

import pytest
from pydantic import ValidationError

from vision_workflow_builder.workflow.geometry import Box, TransformChain, crop_step
from vision_workflow_builder.workflow.ports import (
    VALUE_CLASSES,
    BooleanValue,
    Classification,
    ClassificationsValue,
    ClassMask,
    ClassScore,
    CropsValue,
    Detection,
    DetectionsValue,
    ImageRef,
    ImageValue,
    Instance,
    InstancesValue,
    PortKind,
    PortValueBase,
    ReportValue,
    RleMask,
    ScalarsValue,
    SemanticMaskValue,
    SubImage,
    TilesValue,
    adapt,
    can_connect,
    empty_value,
    instances_to_detections,
    merge_values,
    parse_box,
    parse_chain,
    parse_port_value,
)

IMAGE = ImageRef(content_hash="abc", width=100, height=80)
TILE_CHAIN = TransformChain((crop_step(10, 20),))


def sample_values() -> list[PortValueBase]:
    """Build one non-empty value of every kind.

    Returns:
        The values.
    """
    detection = Detection(
        box=Box(1, 2, 3, 4), class_id="car", score=0.5, region_id="r1", transform=TILE_CHAIN
    )
    mask = RleMask.from_rows([[False, True], [True, True]])
    return [
        ImageValue(image=IMAGE),
        TilesValue(items=(SubImage(image=IMAGE, transform=TILE_CHAIN),)),
        CropsValue(items=(SubImage(image=IMAGE, source_region_id="r1"),)),
        DetectionsValue(items=(detection,)),
        InstancesValue(items=(Instance(detection=detection, mask=mask),)),
        SemanticMaskValue(masks=(ClassMask(class_id="road", mask=mask, score=0.75),), transform=TILE_CHAIN),
        ClassificationsValue(
            items=(Classification(region_id="r1", top_k=(ClassScore(class_id="car", score=1),)),)
        ),
        ScalarsValue(values={"count": 3.0}),
        BooleanValue(value=True),
        ReportValue(rows=({"region": "r1", "n": 1},)),
    ]


def test_every_kind_has_a_value_class() -> None:
    """The registry of value classes covers every kind."""
    assert set(VALUE_CLASSES) == set(PortKind)


@pytest.mark.parametrize("value", sample_values())
def test_values_round_trip_through_json(value: PortValueBase) -> None:
    """Every value survives JSON and keeps its content hash."""
    assert isinstance(value, VALUE_CLASSES[value.kind])
    data = value.model_dump(mode="json")
    parsed = parse_port_value(data)
    assert parsed == value
    assert parsed.content_hash() == value.content_hash()


@pytest.mark.parametrize("kind", list(PortKind))
def test_empty_values_are_typed_and_marked(kind: PortKind) -> None:
    """The empty value of each kind has that kind and remembers the gate."""
    value = empty_value(kind, "gate")
    assert value.kind == kind
    assert value.is_skipped
    assert value.skipped_by == "gate"
    assert not empty_value(kind).is_skipped


def test_empty_values_hold_nothing() -> None:
    """Empty values carry no payload."""
    assert ImageValue().image is None
    assert DetectionsValue().items == ()
    assert BooleanValue().value is False
    assert ScalarsValue().values == {}


def test_values_are_frozen_and_strict() -> None:
    """Values cannot change and unknown fields or bad scores are refused."""
    value = BooleanValue(value=True)
    with pytest.raises(ValidationError):
        value.value = False
    with pytest.raises(ValidationError):
        BooleanValue.model_validate({"value": True, "extra": 1})
    with pytest.raises(ValidationError):
        ClassScore(class_id="car", score=1.5)


def test_detection_to_original() -> None:
    """A tile detection maps back to original coordinates with an empty chain."""
    detection = Detection(box=Box(1, 2, 3, 4), class_id="car", transform=TILE_CHAIN)
    original = detection.to_original()
    assert original is not None
    assert original.box == Box(11, 22, 13, 24)
    assert original.transform == TransformChain()
    assert original.class_id == "car"
    assert detection.to_original(clip_to=(5, 5)) is None


def test_geometry_fields_parse_json_and_refuse_garbage() -> None:
    """Boxes and chains accept their JSON lists and refuse anything else."""
    assert parse_box([0, 0, 1, 1]) == Box(0, 0, 1, 1)
    assert parse_chain([[1, 0, 0, 0, 1, 0]]) == TransformChain((crop_step(0, 0),))
    assert parse_chain(TILE_CHAIN) is TILE_CHAIN
    for bad in ("x", [1, 2], [3, 0, 1, 1]):
        with pytest.raises(ValueError):
            parse_box(bad)
    for bad in ("x", [[1, 2]], [["a"]]):
        with pytest.raises(ValueError):
            parse_chain(bad)
    with pytest.raises(ValidationError):
        Detection.model_validate({"box": [3, 0, 1, 1], "class_id": "c"})


def test_rle_mask_encode_decode() -> None:
    """Masks encode row-major starting with background and decode back."""
    rows = [[True, True, False], [False, False, True]]
    mask = RleMask.from_rows(rows)
    assert mask.counts == (0, 2, 3, 1)
    assert mask.to_rows() == rows
    assert mask.area == 3
    assert RleMask.from_rows([]).counts == ()
    with pytest.raises(ValueError, match="same length"):
        RleMask.from_rows([[True], [True, False]])
    with pytest.raises(ValidationError):
        RleMask(width=2, height=2, counts=(1, 1))


def test_adapters_and_connections() -> None:
    """Instances feed detection inputs by dropping masks; other mismatches cannot connect."""
    assert can_connect(PortKind.DETECTIONS, PortKind.DETECTIONS)
    assert can_connect(PortKind.INSTANCES, PortKind.DETECTIONS)
    assert not can_connect(PortKind.DETECTIONS, PortKind.INSTANCES)
    instances = sample_values()[4]
    assert isinstance(instances, InstancesValue)
    adapted = adapt(instances, PortKind.DETECTIONS)
    assert isinstance(adapted, DetectionsValue)
    assert adapted.items == (instances.items[0].detection,)
    assert adapt(adapted, PortKind.DETECTIONS) is adapted
    skipped = adapt(InstancesValue(skipped_by="g"), PortKind.DETECTIONS)
    assert skipped.skipped_by == "g"
    with pytest.raises(TypeError):
        adapt(adapted, PortKind.IMAGE)
    with pytest.raises(TypeError):
        instances_to_detections(adapted)


@pytest.mark.parametrize(
    ("second", "message"),
    [
        (ClassMask(class_id="sky", mask=RleMask.from_rows([[True]])), "same size"),
        (ClassMask(class_id="road", mask=RleMask.from_rows([[True, False]])), "at most once"),
    ],
)
def test_semantic_masks_share_one_size_and_name_each_class_once(second: ClassMask, message: str) -> None:
    """Masks of different sizes, or two masks of one class, are refused."""
    first = ClassMask(class_id="road", mask=RleMask.from_rows([[False, True]]))
    with pytest.raises(ValidationError, match=message):
        SemanticMaskValue(masks=(first, second))


def test_huge_masks_are_refused() -> None:
    """A mask over the pixel limit is refused before any run is decoded."""
    with pytest.raises(ValidationError, match="exceeds"):
        RleMask(width=10**9, height=10**9, counts=(10**18,))


def test_scalars_and_report_rows_are_frozen_deep_copies() -> None:
    """Their contents cannot change after the value was hashed or cached."""
    numbers = {"count": 2.0}
    row: dict[str, object] = {"box": [1, 2], "meta": {"k": "v"}}
    scalars = ScalarsValue(values=numbers)
    report = ReportValue(rows=(row,))
    digests = (scalars.content_hash(), report.content_hash())
    numbers["count"] = 5.0
    row["box"].append(3)  # type: ignore[attr-defined]
    with pytest.raises(TypeError):
        scalars.values["count"] = 1.0  # type: ignore[index]
    with pytest.raises(TypeError):
        report.rows[0]["box"] = []  # type: ignore[index]
    with pytest.raises(TypeError):
        report.rows[0]["meta"]["k"] = "w"  # type: ignore[index]
    assert (scalars.content_hash(), report.content_hash()) == digests
    assert report.model_dump(mode="json")["rows"] == [{"box": [1, 2], "meta": {"k": "v"}}]
    assert parse_port_value(report.model_dump(mode="json")) == report
    assert parse_port_value(scalars.model_dump(mode="json")) == scalars
    with pytest.raises(ValidationError):
        ScalarsValue(values={"count": float("nan")})


@pytest.mark.parametrize(
    ("counts", "canonical"),
    [
        ((0, 3, 0, 2, 1), (0, 5, 1)),
        ((2, 0, 2, 0), (4,)),
        ((0, 0, 4), (4,)),
        ((0, 4, 0), (0, 4)),
        ((0, 0), ()),
        ((0, 2, 3, 1), (0, 2, 3, 1)),
    ],
)
def test_rle_zero_length_runs_are_merged_to_the_canonical_form(
    counts: tuple[int, ...], canonical: tuple[int, ...]
) -> None:
    """Equal masks hash equally however their zero-length runs were written."""
    total = sum(counts)
    mask = RleMask(width=total, height=1 if total else 0, counts=counts)
    assert mask.counts == canonical
    assert mask.model_dump(mode="json")["counts"] == list(canonical)


def test_merge_values_joins_items_in_order() -> None:
    """One value is returned as is; several are concatenated; skipped only when all are skipped."""
    first = DetectionsValue(items=(Detection(box=Box(0, 0, 1, 1), class_id="a"),))
    second = DetectionsValue(items=(Detection(box=Box(2, 2, 3, 3), class_id="b"),))
    assert merge_values([first]) is first
    assert merge_values([first, second]).items == first.items + second.items  # type: ignore[attr-defined]
    gone = DetectionsValue(skipped_by="g")
    assert merge_values([gone, first]).skipped_by is None
    assert merge_values([gone, DetectionsValue(skipped_by="h")]) == gone


def test_merge_values_refuses_other_kinds() -> None:
    """Only list kinds of one kind merge."""
    with pytest.raises(TypeError):
        merge_values([BooleanValue(), BooleanValue()])
    with pytest.raises(TypeError):
        merge_values([DetectionsValue(), CropsValue()])
