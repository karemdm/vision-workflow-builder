"""Tests for vision_workflow_builder.workflow.model_checks."""

import pytest
from tests.fixtures.workflow.blocks import make_catalog, node

from vision_workflow_builder.workflow.blocks import builtin_registry
from vision_workflow_builder.workflow.graph import Workflow
from vision_workflow_builder.workflow.model_checks import (
    SlotModel,
    model_ids,
    model_issues,
    node_model_id,
)
from vision_workflow_builder.workflow.validation import validate_workflow


def detect(model_id: object, class_set: tuple[str | None, ...] | None = ("car",)) -> Workflow:
    """Build a workflow with one Detect node.

    Args:
        model_id: Value of the ``model_id`` parameter.
        class_set: The node's class set.

    Returns:
        The workflow.
    """
    return Workflow(nodes=(node("det", "detect@1", {"model_id": model_id}, class_set),))


@pytest.mark.parametrize(
    ("block", "params", "expected"),
    [
        ("detect@1", {"model_id": "m1"}, "m1"),
        ("classify@1", {"model_id": "m1"}, "m1"),
        ("segment_semantic@1", {"model_id": "m1"}, "m1"),
        ("zero_shot_detect@1", {"model_id": "m1"}, "m1"),
        ("detect@1", {"model_id": ""}, None),
        ("detect@1", {}, None),
        ("detect@1", {"model_id": 3}, None),
        ("slice@1", {"model_id": "m1"}, None),
    ],
)
def test_node_model_id(block: str, params: dict[str, object], expected: str | None) -> None:
    """Only a model node (Detect, Classify, Semantic segmentation) with a text model id names a model."""
    assert node_model_id(node("n", block, params)) == expected


def test_model_ids_are_distinct() -> None:
    """The models of all model nodes are listed once each."""
    workflow = Workflow(
        nodes=(
            node("a", "detect@1", {"model_id": "m1"}),
            node("b", "detect@1", {"model_id": "m1"}),
            node("c", "classify@1", {"model_id": "m2"}),
            node("d", "slice@1"),
        )
    )
    assert model_ids(workflow) == {"m1", "m2"}


DETECTOR = SlotModel("detection", 2)


@pytest.mark.parametrize(
    ("model_id", "class_set", "counts", "expected"),
    [
        ("gone", ("car",), {}, [("workflow_model_not_found", "model_id", "model_not_found")]),
        (
            "m1",
            ("car", "bus", "truck"),
            {"m1": DETECTOR},
            [("workflow_class_set_too_long", "class_set", "class_set_too_long")],
        ),
        (
            "m1",
            ("car", None, "bus"),
            {"m1": DETECTOR},
            [("workflow_class_set_too_long", "class_set", "class_set_too_long")],
        ),
        (
            "m1",
            ("car",),
            {"m1": SlotModel("classification", 2)},
            [("workflow_model_task_mismatch", "model_id", "model_task_mismatch")],
        ),
        ("m1", ("car", None), {"m1": DETECTOR}, []),
        ("m1", ("car", "bus"), {"m1": DETECTOR}, []),
        ("m1", ("car",), {"m1": DETECTOR}, []),
        ("m1", None, {"m1": DETECTOR}, []),
        ("", ("car",), {}, []),
    ],
)
def test_model_issues(
    model_id: str,
    class_set: tuple[str | None, ...] | None,
    counts: dict[str, SlotModel],
    expected: list[tuple[str, str, str]],
) -> None:
    """A missing model, a model of another task or a class set longer than the model is an issue."""
    issues = model_issues(node("det", "detect@1", {"model_id": model_id}, class_set), counts)
    assert [(i.code.value, i.param, i.rule) for i in issues] == expected
    assert all(issue.node_id == "det" for issue in issues)


def test_validate_runs_the_model_checks_only_when_given_the_models() -> None:
    """Without a models mapping the checks are skipped; with one the issues are reported."""
    workflow = detect("gone")
    registry, catalog = builtin_registry(), make_catalog()
    skipped = validate_workflow(workflow, registry, catalog)
    assert "workflow_model_not_found" not in [i.code.value for i in skipped]
    checked = validate_workflow(workflow, registry, catalog, {})
    assert "workflow_model_not_found" in [i.code.value for i in checked]


@pytest.mark.parametrize(
    ("block", "task", "other"),
    [
        ("classify@1", "classification", "detection"),
        ("segment_semantic@1", "semantic_segmentation", "classification"),
    ],
)
def test_classify_and_segment_nodes_need_a_model_of_their_task(block: str, task: str, other: str) -> None:
    """Classify and Semantic segmentation check their model like Detect, against their own task."""
    model_node = node("n", block, {"model_id": "m1"}, ("car",))
    assert model_issues(model_node, {"m1": SlotModel(task, 1)}) == []
    mismatch = model_issues(model_node, {"m1": SlotModel(other, 1)})
    assert [issue.code.value for issue in mismatch] == ["workflow_model_task_mismatch"]


OWL = SlotModel("zero_shot_detection", 3, ("cat", "dog", "red car"))


@pytest.mark.parametrize(
    ("prompts", "class_set", "expected"),
    [
        (["Cat", "red  car"], ("feline", "car"), []),
        (["cat"], ("feline", None), [("workflow_class_set_too_long", "class_set", "class_set_too_long")]),
        (["cat", "horse"], ("feline",), [("workflow_prompt_not_in_model", "prompts", "prompt_not_in_model")]),
        (
            None,
            ("feline",),
            [("workflow_class_set_too_long", "class_set", "class_set_too_long")],
        ),
    ],
)
def test_a_zero_shot_node_checks_its_prompts_against_the_vocabulary(
    prompts: list[str] | None, class_set: tuple[str | None, ...], expected: list[tuple[str, str, str]]
) -> None:
    """Prompts must be vocabulary entries (any case or spacing); the class set maps the prompts."""
    params: dict[str, object] = (
        {"model_id": "m1"} if prompts is None else {"model_id": "m1", "prompts": prompts}
    )
    issues = model_issues(node("zs", "zero_shot_detect@1", params, class_set), {"m1": OWL})
    assert [(i.code.value, i.param, i.rule) for i in issues] == expected
    wrong_task = model_issues(node("zs", "zero_shot_detect@1", params, class_set), {"m1": DETECTOR})
    assert [issue.code.value for issue in wrong_task] == ["workflow_model_task_mismatch"]
