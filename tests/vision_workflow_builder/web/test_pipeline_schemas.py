"""Tests for vision_workflow_builder.web.pipeline_schemas."""

from vision_workflow_builder.pipeline.issues import PipelineIssue, PipelineIssueCode
from vision_workflow_builder.web.pipeline_schemas import PipelineIssueResponse


def test_issue_response_keeps_every_location_field() -> None:
    """The code is sent as text with its node, edge, port and field."""
    issue = PipelineIssue(PipelineIssueCode.UNKNOWN_PORT, "no port", node_id="n", edge_id="e", port="p")
    assert PipelineIssueResponse.from_issue(issue).model_dump() == {
        "code": "pipeline_unknown_port",
        "message": "no port",
        "node_id": "n",
        "edge_id": "e",
        "port": "p",
        "field": None,
    }
