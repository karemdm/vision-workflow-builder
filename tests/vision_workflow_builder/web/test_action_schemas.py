"""Tests for vision_workflow_builder.web.action_schemas."""

import pytest
from pydantic import ValidationError
from sqlalchemy.orm import Session
from tests.vision_workflow_builder.conftest import FakeClock
from tests.vision_workflow_builder.storage.test_project_tables import add_project
from tests.vision_workflow_builder.storage.test_run_tables import block_run, insert

from vision_workflow_builder.web.action_schemas import ActionRequest, RunRowResponse


def test_request_defaults_and_refuses_unknown_fields() -> None:
    """Without a body a use has no node and no parameters; extra fields are refused."""
    request = ActionRequest()
    assert (request.block_id, request.params) == (None, {})
    with pytest.raises(ValidationError):
        ActionRequest.model_validate({"params": {}, "other": 1})


def test_response_reads_a_block_run_row(session: Session, clock: FakeClock) -> None:
    """Every column of a stored row has a field, so block runs and action rows share the schema."""
    row = block_run(add_project(session, clock).id, clock)
    insert(session, row)
    response = RunRowResponse.model_validate(row, from_attributes=True)
    assert (response.id, response.kind, response.state, response.action) == ("b1", "block", "queued", None)
    assert set(RunRowResponse.model_fields) == {column.key for column in type(row).__table__.columns}
