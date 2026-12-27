"""Tests for vision_workflow_builder.web.versioned_document_schemas."""

import pytest
from pydantic import ValidationError

from vision_workflow_builder.web.versioned_document_schemas import NOTE_CAP, SaveVersionRequest


def test_request_needs_a_document_object_and_caps_the_note() -> None:
    """The document must be an object, the note is optional and capped, unknown fields are refused."""
    assert SaveVersionRequest(document={"a": 1}).note is None
    for bad in ({"document": []}, {"document": {}, "note": "n" * (NOTE_CAP + 1)}, {"document": {}, "x": 1}):
        with pytest.raises(ValidationError):
            SaveVersionRequest(**bad)
