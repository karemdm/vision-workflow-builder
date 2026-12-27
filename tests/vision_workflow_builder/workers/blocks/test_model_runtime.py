"""Tests for vision_workflow_builder.workers.blocks.model_runtime."""

import pytest
from tests.fixtures.workflow.blocks import node

from vision_workflow_builder.workers.blocks.model_runtime import ModelFile, ModelRuntime
from vision_workflow_builder.workflow.graph import Workflow


def test_runtime_from_worker_params() -> None:
    """Models, item images and ordered class sets are read; a malformed model entry is refused."""
    workflow = Workflow(nodes=(node("det", "detect@1", {"model_id": "m"}, ("car", "bus")),), edges=())
    entry = {"path": "m.onnx", "version": "v", "input_width": 640, "input_height": "480", "class_count": 2}
    params = {
        "models": {"m": entry},
        "items": [{"item_id": "a", "content_hash": "h", "path": "a.png"}, {"item_id": "b"}, "x"],
    }
    runtime = ModelRuntime.from_params(params, workflow)
    assert runtime.models == {"m": ModelFile("m.onnx", "v", 640, 480, 2, "raw", "detection")}
    owl = entry | {"head": "text_queries", "task": "zero_shot_detection", "class_names": ["cat", "dog"]}
    read = ModelRuntime.from_params({"models": {"m": owl}}, workflow).models["m"]
    assert (read.head, read.task, read.class_names) == ("text_queries", "zero_shot_detection", ("cat", "dog"))
    assert runtime.images == {"h": "a.png"} and runtime.class_sets == {"det": ("car", "bus")}
    skipped = Workflow(nodes=(node("det", "detect@1", {"model_id": "m"}, ("car", None)),), edges=())
    assert ModelRuntime.from_params(params, skipped).class_sets == {"det": ("car", None)}
    assert ModelRuntime.from_params({}, Workflow(nodes=(), edges=())) == ModelRuntime()
    for broken in ({"path": "m.onnx"}, entry | {"class_count": "two"}, None):
        with pytest.raises(ValueError, match="invalid model entry 'm'"):
            ModelRuntime.from_params({"models": {"m": broken}}, workflow)
