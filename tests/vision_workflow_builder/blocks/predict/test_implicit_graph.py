"""Tests for vision_workflow_builder.blocks.predict.implicit_graph."""

import pytest

from vision_workflow_builder.blocks.predict.errors import PredictError
from vision_workflow_builder.blocks.predict.implicit_graph import ClassMapping, implicit_document, map_classes
from vision_workflow_builder.workflow.hashing import canonical_json
from vision_workflow_builder.workflow.serialization import load_workflow


@pytest.mark.parametrize(
    ("task", "block", "port"),
    [
        ("detection", "detect@1", "detections"),
        ("classification", "classify@1", "classifications"),
        ("semantic_segmentation", "segment_semantic@1", "semantic_mask"),
    ],
)
def test_the_implicit_graph_runs_the_model_slot_of_its_task(task: str, block: str, port: str) -> None:
    """Input feeds the model slot and Output; the slot's output goes to the Output port of the same kind."""
    document = implicit_document("m1", task, ["c1", None])
    workflow = load_workflow(canonical_json(document))
    slot = next(node for node in workflow.nodes if str(node.block) == block)
    assert slot.params == {"model_id": "m1"} and slot.class_set == ("c1", None)
    assert sorted(str(node.block) for node in workflow.nodes) == sorted(["input@1", block, "output@1"])
    links = {(e.source.node, e.source.port, e.target.node, e.target.port) for e in workflow.edges}
    assert links == {
        ("input", "image", slot.id, "image"),
        (slot.id, port, "output", port),
        ("input", "image", "output", "image"),
    }


@pytest.mark.parametrize("task", ["zero_shot_detection", "instance_segmentation"])
def test_a_task_without_an_implicit_graph_needs_an_item_graph(task: str) -> None:
    """Zero-shot models (and any task without a slot) run only through a saved item graph."""
    with pytest.raises(PredictError) as refused:
        implicit_document("zs", task, [])
    assert refused.value.code == "predict_needs_graph"
    assert refused.value.params == {"model_id": "zs", "task": task}


def test_classes_map_by_name_ignoring_case_and_accents_and_unmatched_ones_are_dropped() -> None:
    """Names match ignoring case, accents and outer spaces; a model class with no match becomes None."""
    project = [("c1", "person"), ("c2", "car"), ("c3", "caminhão")]
    mapping = map_classes(["Person", "dog", " CAR ", "Caminhao"], project)
    assert mapping == ClassMapping(("c1", None, "c2", "c3"), ("dog",))
    assert mapping.matched == 3
    assert map_classes(["dog"], [("c1", "person")]).matched == 0
