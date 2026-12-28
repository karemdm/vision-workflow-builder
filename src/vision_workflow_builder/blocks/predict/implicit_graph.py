"""The implicit item graph of a Predict block and the mapping of model classes to project classes.

A Predict block without a saved item graph runs its model through the graph the model's task implies
(docs/design/13-slice1-contracts.md §5.2): Input, then Detect, Classify or Semantic segmentation, then
Output. Zero-shot detectors need search texts, so they run only through a saved item graph and are
refused here. Model class names map to project classes by name, ignoring case and accents; model
classes without a project class are left out of the model slot's class set (``None``, "Not used") and
reported as dropped.

The functions are pure: the service validates the document, puts it in canonical form and hashes it.
No code was copied from karemdm/activelabel or karemdm/continuous-learning.
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Any

from vision_workflow_builder.blocks.predict.errors import PredictError, PredictErrorCode
from vision_workflow_builder.storage.engine import fold_text
from vision_workflow_builder.workflow.blocks.classify import Classify
from vision_workflow_builder.workflow.blocks.detect import Detect
from vision_workflow_builder.workflow.blocks.input import Input
from vision_workflow_builder.workflow.blocks.output import Output
from vision_workflow_builder.workflow.blocks.segment_semantic import SegmentSemantic
from vision_workflow_builder.workflow.spec import BlockRef

SCHEMA_VERSION = 1
"""Workflow document schema version of the implicit graph."""
INPUT_NODE = "input"
OUTPUT_NODE = "output"
IMAGE_PORT = "image"


@dataclass(frozen=True)
class ImplicitSlot:
    """The model block an implicit graph uses for one model task.

    Attributes:
        block: Block type and version of the model slot.
        output_port: Its output port, linked to the Output port of the same name.
    """

    block: BlockRef
    output_port: str


TASK_SLOTS: Mapping[str, ImplicitSlot] = {
    "detection": ImplicitSlot(Detect.spec.ref, "detections"),
    "classification": ImplicitSlot(Classify.spec.ref, "classifications"),
    "semantic_segmentation": ImplicitSlot(SegmentSemantic.spec.ref, "semantic_mask"),
}
"""Model slot per model task (``ModelView.task``)."""


@dataclass(frozen=True)
class ClassMapping:
    """Model classes mapped to project classes.

    Attributes:
        class_set: Project class id per model class index, ``None`` for a model class left out.
        dropped: Names of the model classes no project class matches, in model index order.
    """

    class_set: tuple[str | None, ...]
    dropped: tuple[str, ...]

    @property
    def matched(self) -> int:
        """Count the model classes that map to a project class.

        Returns:
            The number of non-``None`` entries of the class set.
        """
        return sum(1 for entry in self.class_set if entry is not None)


def map_classes(model_classes: Sequence[str], project_classes: Sequence[tuple[str, str]]) -> ClassMapping:
    """Map model class names to project classes by name, ignoring case and accents.

    Args:
        model_classes: Class names of the model, in index order.
        project_classes: ``(id, name)`` of the project's active classes, in catalog order.

    Returns:
        The class set and the dropped model class names.
    """
    by_name: dict[str, str] = {}
    for class_id, name in project_classes:
        by_name.setdefault(fold_text(name.strip()) or "", class_id)
    class_set = tuple(by_name.get(fold_text(name.strip()) or "") for name in model_classes)
    dropped = tuple(name for name, entry in zip(model_classes, class_set, strict=True) if entry is None)
    return ClassMapping(class_set, dropped)


def slot_for(model_id: str, task: str) -> ImplicitSlot:
    """Find the model slot of a model task.

    Args:
        model_id: The model, named in the refusal.
        task: Its task.

    Returns:
        The slot.

    Raises:
        PredictError: ``predict_needs_graph`` for a task without an implicit graph (zero-shot detection).
    """
    slot = TASK_SLOTS.get(task)
    if slot is None:
        raise PredictError(
            PredictErrorCode.NEEDS_GRAPH,
            f"a {task} model runs only through an item graph",
            {"model_id": model_id, "task": task},
        )
    return slot


def edge(edge_id: str, source: tuple[str, str], target: tuple[str, str]) -> dict[str, Any]:
    """Build one edge of a workflow document.

    Args:
        edge_id: Edge id.
        source: ``(node, port)`` it leaves.
        target: ``(node, port)`` it enters.

    Returns:
        The edge.
    """
    return {
        "id": edge_id,
        "source": {"node": source[0], "port": source[1]},
        "target": {"node": target[0], "port": target[1]},
    }


def implicit_document(model_id: str, task: str, class_set: Sequence[str | None]) -> dict[str, Any]:
    """Build the implicit item graph of a model: Input, the model slot of its task, Output.

    Args:
        model_id: The model the slot runs.
        task: The model's task.
        class_set: Project class id per model class index (see :func:`map_classes`).

    Returns:
        A workflow document (not yet canonical); the slot node is named after its block type.

    Raises:
        PredictError: ``predict_needs_graph`` for a task without an implicit graph (zero-shot detection).
    """
    slot = slot_for(model_id, task)
    model_node = slot.block.type
    return {
        "schema_version": SCHEMA_VERSION,
        "nodes": [
            {"id": INPUT_NODE, "block": str(Input.spec.ref)},
            {
                "id": model_node,
                "block": str(slot.block),
                "params": {"model_id": model_id},
                "class_set": list(class_set),
            },
            {"id": OUTPUT_NODE, "block": str(Output.spec.ref)},
        ],
        "edges": [
            edge("e1", (INPUT_NODE, IMAGE_PORT), (model_node, IMAGE_PORT)),
            edge("e2", (model_node, slot.output_port), (OUTPUT_NODE, slot.output_port)),
            edge("e3", (INPUT_NODE, IMAGE_PORT), (OUTPUT_NODE, IMAGE_PORT)),
        ],
    }
