"""Tests for vision_workflow_builder.workflow.model_checks."""

import pytest
from tests.fixtures.workflow.blocks import make_catalog, node

from vision_workflow_builder.workflow.blocks import builtin_registry
from vision_workflow_builder.workflow.graph import Workflow
from vision_workflow_builder.workflow.model_checks import detect_model_ids, model_issues, node_model_id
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
        ("detect@1", {"model_id": ""}, None),
        ("detect@1", {}, None),
        ("detect@1", {"model_id": 3}, None),
        ("slice@1", {"model_id": "m1"}, None),
    ],
)
def test_node_model_id(block: str, params: dict[str, object], expected: str | None) -> None:
    """Only a Detect node with a non-empty text model id names a model."""
    assert node_model_id(node("n", block, params)) == expected


def test_detect_model_ids_are_distinct() -> None:
    """The models of all Detect nodes are listed once each."""
    workflow = Workflow(
        nodes=(
            node("a", "detect@1", {"model_id": "m1"}),
            node("b", "detect@1", {"model_id": "m1"}),
            node("c", "detect@1", {"model_id": "m2"}),
            node("d", "slice@1"),
        )
    )
    assert detect_model_ids(workflow) == {"m1", "m2"}


@pytest.mark.parametrize(
    ("model_id", "class_set", "counts", "expected"),
    [
        ("gone", ("car",), {}, [("workflow_model_not_found", "model_id", "model_not_found")]),
        (
            "m1",
            ("car", "bus", "truck"),
            {"m1": 2},
            [("workflow_class_set_too_long", "class_set", "class_set_too_long")],
        ),
        (
            "m1",
            ("car", None, "bus"),
            {"m1": 2},
            [("workflow_class_set_too_long", "class_set", "class_set_too_long")],
        ),
        ("m1", ("car", None), {"m1": 2}, []),
        ("m1", ("car", "bus"), {"m1": 2}, []),
        ("m1", ("car",), {"m1": 2}, []),
        ("m1", None, {"m1": 2}, []),
        ("", ("car",), {}, []),
    ],
)
def test_model_issues(
    model_id: str,
    class_set: tuple[str | None, ...] | None,
    counts: dict[str, int],
    expected: list[tuple[str, str, str]],
) -> None:
    """A missing model or a class set longer than the model (``None`` counts) is an issue."""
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
