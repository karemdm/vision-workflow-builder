"""Checks of model blocks (Detect, Classify, Semantic segmentation, Zero-shot detect) against their models.

See model-picker.md §9.

This module is pure: it never reads the model registry. The caller (the project layer, which may reach
the database) loads the models the document names and passes ``slot_models``, the task and number of
classes of each model that exists, keyed by model id. A model id missing from that mapping names no
imported model. When no mapping is given the checks are skipped, so a caller that cannot look models up
(the run planner, which reports an unknown model when the run starts) keeps working unchanged.

Each model block runs models of one task (``MODEL_BLOCK_TASKS``): a Detect node naming a classifier, a
Classify node naming a detector or a Semantic segmentation node naming either, is ``MODEL_TASK_MISMATCH``.

A Zero-shot detect node maps its ``prompts`` (not the model's classes) to its class set, so its class set
is measured against the prompt list, and every prompt must be one of the model's vocabulary entries
(``PROMPT_NOT_IN_MODEL``).
"""

from collections.abc import Mapping
from dataclasses import dataclass

from vision_workflow_builder.workflow.errors import ValidationIssue, WorkflowErrorCode
from vision_workflow_builder.workflow.graph import Node, Workflow
from vision_workflow_builder.workflow.prompts import unknown_prompts

MODEL_BLOCK_TASKS = {
    "detect": "detection",
    "classify": "classification",
    "segment_semantic": "semantic_segmentation",
    "zero_shot_detect": "zero_shot_detection",
}
"""Task of the models each model block type runs (spelled as ``core/model_heads.py``)."""
MODEL_PARAM = "model_id"
CLASS_SET_PARAM = "class_set"
PROMPTS_PARAM = "prompts"
ZERO_SHOT_BLOCK = "zero_shot_detect"


@dataclass(frozen=True)
class SlotModel:
    """What the checks need to know about an imported model.

    Attributes:
        task: ``detection``, ``classification``, ``semantic_segmentation`` or ``zero_shot_detection``.
        class_count: Number of model classes.
        class_names: Model classes in index order (a zero-shot detector's vocabulary); may be left empty
            for the other tasks, which only need the count.
    """

    task: str
    class_count: int
    class_names: tuple[str, ...] = ()


def model_choice_issues(model_id: str) -> list[ValidationIssue]:
    """Require a model block to name a model (the block's own rule, before any registry lookup).

    Args:
        model_id: The block's ``model_id`` parameter.

    Returns:
        A ``BLOCK_RULE`` issue (rule ``model_required``) when it is empty, else nothing.
    """
    if model_id:
        return []
    return [
        ValidationIssue(
            WorkflowErrorCode.BLOCK_RULE, "choose a model", param=MODEL_PARAM, rule="model_required"
        )
    ]


def node_model_id(node: Node) -> str | None:
    """Return the model a model node names.

    Args:
        node: The node.

    Returns:
        The model id, or ``None`` for other blocks and for a model node with no model chosen (the
        block's own rule reports that).
    """
    if node.block.type not in MODEL_BLOCK_TASKS:
        return None
    model_id = node.params.get(MODEL_PARAM)
    return model_id if isinstance(model_id, str) and model_id else None


def model_ids(workflow: Workflow) -> frozenset[str]:
    """List the models the model nodes of a workflow name.

    Args:
        workflow: The workflow.

    Returns:
        The distinct model ids.
    """
    return frozenset(model_id for node in workflow.nodes if (model_id := node_model_id(node)) is not None)


def model_issues(node: Node, slot_models: Mapping[str, SlotModel]) -> list[ValidationIssue]:
    """Check one node's model and class set against the models that exist.

    Args:
        node: The node.
        slot_models: Task and class count of each imported model, by model id.

    Returns:
        ``MODEL_NOT_FOUND`` when the model does not exist, ``MODEL_TASK_MISMATCH`` when the block does
        not run models of its task, ``CLASS_SET_TOO_LONG`` when the class set is longer than the model's
        classes (a shorter one is valid: trailing classes are dropped), or for Zero-shot detect longer
        than its prompts, and ``PROMPT_NOT_IN_MODEL`` for a prompt outside the model's vocabulary.
    """
    model_id = node_model_id(node)
    if model_id is None:
        return []
    model = slot_models.get(model_id)
    if model is None:
        return [
            ValidationIssue(
                WorkflowErrorCode.MODEL_NOT_FOUND,
                f"model {model_id!r} is not imported",
                node_id=node.id,
                param=MODEL_PARAM,
                rule="model_not_found",
            )
        ]
    wanted = MODEL_BLOCK_TASKS[node.block.type]
    if model.task != wanted:
        return [
            ValidationIssue(
                WorkflowErrorCode.MODEL_TASK_MISMATCH,
                f"model {model_id!r} is a {model.task} model; {node.block} runs {wanted} models",
                node_id=node.id,
                param=MODEL_PARAM,
                rule="model_task_mismatch",
            )
        ]
    if node.block.type == ZERO_SHOT_BLOCK:
        return prompt_model_issues(node, model)
    if node.class_set is not None and len(node.class_set) > model.class_count:
        return [class_set_too_long(node, f"the model has {model.class_count}")]
    return []


def class_set_too_long(node: Node, limit: str) -> ValidationIssue:
    """Build the issue of a class set with more entries than what it maps.

    Args:
        node: The node.
        limit: What it maps, for the message (``the model has 3``).

    Returns:
        A ``CLASS_SET_TOO_LONG`` issue.
    """
    count = len(node.class_set or ())
    return ValidationIssue(
        WorkflowErrorCode.CLASS_SET_TOO_LONG,
        f"class set of {node.id} has {count} classes but {limit}",
        node_id=node.id,
        param=CLASS_SET_PARAM,
        rule="class_set_too_long",
    )


def prompt_model_issues(node: Node, model: SlotModel) -> list[ValidationIssue]:
    """Check a Zero-shot detect node's prompts and class set against its model.

    Args:
        node: A Zero-shot detect node naming an imported model of its task.
        model: That model.

    Returns:
        ``PROMPT_NOT_IN_MODEL`` for the first prompt outside the vocabulary, ``CLASS_SET_TOO_LONG`` when
        the class set is longer than the prompt list.
    """
    raw = node.params.get(PROMPTS_PARAM)
    prompts = [prompt for prompt in raw if isinstance(prompt, str)] if isinstance(raw, list | tuple) else []
    issues: list[ValidationIssue] = []
    missing = unknown_prompts(prompts, model.class_names)
    if missing:
        issues.append(
            ValidationIssue(
                WorkflowErrorCode.PROMPT_NOT_IN_MODEL,
                f"prompt {missing[0]!r} is not in the vocabulary of the model",
                node_id=node.id,
                param=PROMPTS_PARAM,
                rule="prompt_not_in_model",
            )
        )
    if node.class_set is not None and len(node.class_set) > len(prompts):
        issues.append(class_set_too_long(node, f"the block has {len(prompts)} prompts"))
    return issues
