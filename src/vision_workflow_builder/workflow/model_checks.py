"""Checks of Detect blocks against the models they name (docs/design/screens/model-picker.md §9).

This module is pure: it never reads the model registry. The caller (the project layer, which may reach
the database) loads the models the document names and passes ``model_class_counts``, the number of
classes of each model that exists, keyed by model id. A model id missing from that mapping names no
imported model. When no mapping is given the checks are skipped, so a caller that cannot look models up
(the run planner, which reports an unknown model when the run starts) keeps working unchanged.
"""

from collections.abc import Mapping

from vision_workflow_builder.workflow.errors import ValidationIssue, WorkflowErrorCode
from vision_workflow_builder.workflow.graph import Node, Workflow

DETECT_BLOCK_TYPE = "detect"
MODEL_PARAM = "model_id"
CLASS_SET_PARAM = "class_set"


def node_model_id(node: Node) -> str | None:
    """Return the model a Detect node names.

    Args:
        node: The node.

    Returns:
        The model id, or ``None`` for other blocks and for a Detect node with no model chosen (the
        block's own rule reports that).
    """
    if node.block.type != DETECT_BLOCK_TYPE:
        return None
    model_id = node.params.get(MODEL_PARAM)
    return model_id if isinstance(model_id, str) and model_id else None


def detect_model_ids(workflow: Workflow) -> frozenset[str]:
    """List the models the Detect nodes of a workflow name.

    Args:
        workflow: The workflow.

    Returns:
        The distinct model ids.
    """
    return frozenset(model_id for node in workflow.nodes if (model_id := node_model_id(node)) is not None)


def model_issues(node: Node, model_class_counts: Mapping[str, int]) -> list[ValidationIssue]:
    """Check one node's model and class set against the models that exist.

    Args:
        node: The node.
        model_class_counts: Class count of each imported model, by model id.

    Returns:
        ``MODEL_NOT_FOUND`` when the model does not exist, ``CLASS_SET_TOO_LONG`` when the class set
        is longer than the model's classes (a shorter one is valid: trailing classes are dropped).
    """
    model_id = node_model_id(node)
    if model_id is None:
        return []
    count = model_class_counts.get(model_id)
    if count is None:
        return [
            ValidationIssue(
                WorkflowErrorCode.MODEL_NOT_FOUND,
                f"model {model_id!r} is not imported",
                node_id=node.id,
                param=MODEL_PARAM,
                rule="model_not_found",
            )
        ]
    if node.class_set is not None and len(node.class_set) > count:
        return [
            ValidationIssue(
                WorkflowErrorCode.CLASS_SET_TOO_LONG,
                f"class set of {node.id} has {len(node.class_set)} classes but the model has {count}",
                node_id=node.id,
                param=CLASS_SET_PARAM,
                rule="class_set_too_long",
            )
        ]
    return []
