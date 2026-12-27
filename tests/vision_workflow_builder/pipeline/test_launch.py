"""Tests for vision_workflow_builder.pipeline.launch."""

from vision_workflow_builder.pipeline.launch import BLOCK_RUN_PARAM, LaunchRequest


def test_activity_params_carry_the_block_run_id() -> None:
    """The activity params keep what the service built and gain the block run id, which wins."""
    request = LaunchRequest("p", "b1", "n1", "import_data", 1, {"params": {}})
    params = request.activity_params({"folder": "C:/data", BLOCK_RUN_PARAM: "other"})
    assert params == {"folder": "C:/data", BLOCK_RUN_PARAM: "b1"}
    assert request.upstream == ()
