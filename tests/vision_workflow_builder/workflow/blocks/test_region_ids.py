"""Tests for vision_workflow_builder.workflow.blocks.region_ids."""

import itertools

import pytest
from tests.fixtures.workflow.detections import det

from vision_workflow_builder.workflow.blocks.region_ids import AUTO_NAMESPACE, assign_region_ids
from vision_workflow_builder.workflow.geometry import IDENTITY_CHAIN, Box, crop_step
from vision_workflow_builder.workflow.ports import Detection

A, B, C = det((0, 0, 10, 10)), det((20, 0, 30, 10)), det((0, 20, 10, 30), class_id="bus")


def ids_of(items: tuple[Detection, ...], namespace: str = AUTO_NAMESPACE, **kwargs: bool) -> list[str | None]:
    """Assign ids and list them."""
    return [item.region_id for item in assign_region_ids(items, namespace, **kwargs)]


def test_ids_are_unique_prefixed_and_empty_input_is_fine() -> None:
    """Every detection gets its own ``r-`` id; nothing in, nothing out."""
    ids = ids_of((A, B, C))
    assert len(set(ids)) == 3 and all(i is not None and i.startswith("r-") for i in ids)
    assert assign_region_ids((), AUTO_NAMESPACE) == ()


def test_ids_depend_on_content_not_on_order() -> None:
    """The same region gets the same id in every edge order and every run."""
    expected = {(d.box, d.class_id): d.region_id for d in assign_region_ids((A, B, C), AUTO_NAMESPACE)}
    for order in itertools.permutations((A, B, C)):
        got = {(d.box, d.class_id): d.region_id for d in assign_region_ids(order, AUTO_NAMESPACE)}
        assert got == expected


def test_namespace_class_and_rounded_box_change_the_id() -> None:
    """A node id namespaces the ids; boxes closer than 0.01 pixel are the same region."""
    base = ids_of((A,))[0]
    assert ids_of((A,), "stitch-1")[0] != base
    assert ids_of((det((0, 0, 10, 10), class_id="bus"),))[0] != base
    assert ids_of((det((0.001, 0, 10, 10)),))[0] == base
    assert ids_of((det((0.5, 0, 10, 10)),))[0] != base
    assert ids_of((det((-0.001, 0, 10, 10)),))[0] == base


def test_the_box_is_read_in_the_original_image() -> None:
    """A tile-local box and the same box in the original frame are the same region."""
    local = Detection(box=Box(0, 0, 10, 10), class_id="car", transform=IDENTITY_CHAIN.then(crop_step(20, 5)))
    plain = det((20, 5, 30, 15))
    assert ids_of((local,)) == ids_of((plain,))


def test_identical_regions_get_distinct_ids_by_descending_score() -> None:
    """Same class and box: ``-1``, ``-2``... suffixes, best score first, in any input order."""
    low, high = det(score=0.2), det(score=0.8)
    forward = assign_region_ids((low, high), AUTO_NAMESPACE)
    backward = assign_region_ids((high, low), AUTO_NAMESPACE)
    assert forward[1].region_id == backward[0].region_id
    assert forward[0].region_id == backward[1].region_id
    assert forward[0].region_id == f"{forward[1].region_id}-1"


@pytest.mark.parametrize(
    ("given", "keep_unique", "kept"),
    [
        (("a", "b", None), True, ("a", "b", None)),
        (("a", "a", "b"), True, (None, None, "b")),
        (("a", "b", "c"), False, (None, None, None)),
    ],
)
def test_unique_ids_are_kept_and_shared_or_missing_ones_are_derived(
    given: tuple[str | None, ...], keep_unique: bool, kept: tuple[str | None, ...]
) -> None:
    """``None`` in ``kept`` means a derived id; others stay as they were."""
    items = tuple(det((i * 20, 0, i * 20 + 10, 10), region=r) for i, r in enumerate(given))
    out = [item.region_id for item in assign_region_ids(items, AUTO_NAMESPACE, keep_unique)]
    assert len(set(out)) == 3
    for got, want, old in zip(out, kept, given, strict=True):
        assert got == want if want else (got is not None and got.startswith("r-") and got != old)


def test_a_derived_id_never_takes_one_that_is_kept() -> None:
    """If a detector already used the id a region would derive, the region gets a suffix."""
    derived = ids_of((A,))[0]
    out = assign_region_ids((det((0, 0, 10, 10)), det((50, 50, 60, 60), region=derived)), AUTO_NAMESPACE)
    assert out[1].region_id == derived and out[0].region_id == f"{derived}-1"
