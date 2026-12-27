"""Tests for vision_workflow_builder.core.model_heads."""

from vision_workflow_builder.core import model_heads
from vision_workflow_builder.core.model_heads import DETECTION_HEADS, MODEL_HEADS, MODEL_TASKS
from vision_workflow_builder.workers.blocks import (
    classify,
    model_runtime,
    segment_semantic,
    yolo,
    zero_shot_detect,
)


def test_tasks_and_heads_are_listed_once_with_raw_first() -> None:
    """The table, the inspection and the workers share exactly these spellings."""
    assert MODEL_TASKS == ("detection", "classification", "semantic_segmentation", "zero_shot_detection")
    assert MODEL_HEADS == ("raw", "end_to_end", "class_scores", "class_map", "text_queries")
    assert MODEL_HEADS[:2] == DETECTION_HEADS


def test_the_workers_spell_tasks_and_heads_like_the_registry() -> None:
    """Workers cannot import ``core``, so they repeat the spellings they use."""
    assert (yolo.HEAD_RAW, yolo.HEAD_END_TO_END) == (model_heads.HEAD_RAW, model_heads.HEAD_END_TO_END)
    assert model_runtime.TASK_DETECTION == model_heads.TASK_DETECTION
    assert classify.TASK_CLASSIFICATION == model_heads.TASK_CLASSIFICATION
    assert segment_semantic.TASK_SEMANTIC_SEGMENTATION == model_heads.TASK_SEMANTIC_SEGMENTATION
    assert zero_shot_detect.TASK_ZERO_SHOT_DETECTION == model_heads.TASK_ZERO_SHOT_DETECTION
