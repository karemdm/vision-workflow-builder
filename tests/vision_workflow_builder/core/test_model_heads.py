"""Tests for vision_workflow_builder.core.model_heads."""

from vision_workflow_builder.core import model_heads
from vision_workflow_builder.core.model_heads import HEAD_END_TO_END, HEAD_RAW, MODEL_HEADS
from vision_workflow_builder.workers.blocks import yolo


def test_head_kinds_are_listed_once_with_raw_first() -> None:
    """The table, the inspection and the worker share exactly these two spellings."""
    assert MODEL_HEADS == (HEAD_RAW, HEAD_END_TO_END) == ("raw", "end_to_end")


def test_the_worker_spells_the_heads_like_the_registry() -> None:
    """Workers cannot import ``core``, so ``yolo.py`` repeats the two spellings."""
    assert (yolo.HEAD_RAW, yolo.HEAD_END_TO_END) == (model_heads.HEAD_RAW, model_heads.HEAD_END_TO_END)
