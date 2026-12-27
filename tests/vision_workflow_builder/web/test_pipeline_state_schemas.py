"""Tests for vision_workflow_builder.web.pipeline_state_schemas."""

from tests.vision_workflow_builder.conftest import FakeClock
from tests.vision_workflow_builder.storage.test_run_tables import block_run

from vision_workflow_builder.orchestration.state import LiveRun
from vision_workflow_builder.web.pipeline_state_schemas import run_row


def test_run_row_shows_the_live_state() -> None:
    """A run row keeps the stored columns and takes the state derived from its activity."""
    row = block_run("p-P", FakeClock(), activity_id="a1")
    row.adopted, row.fingerprint_parts, row.outputs = False, {}, {}
    row.bytes_input = row.bytes_output = row.bytes_tmp = 0
    response = run_row(LiveRun(row, "running", 0.5))
    assert (response.id, response.state, response.activity_id) == ("b1", "running", "a1")
