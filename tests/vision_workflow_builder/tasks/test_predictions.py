"""Tests for vision_workflow_builder.tasks.predictions (the endpoint tests cover the rest)."""

from typing import Any

import pytest

from vision_workflow_builder.tasks.predictions import has_output_block


@pytest.mark.parametrize(
    ("document", "expected"),
    [
        ({"nodes": [{"id": "a", "block": "input@1"}, {"id": "o", "block": "output@1"}]}, True),
        ({"nodes": [{"id": "o", "block": "output@2"}]}, True),
        ({"nodes": [{"id": "a", "block": "input@1"}]}, False),
        ({"nodes": [{"id": "a", "block": "my_output@1"}]}, False),
        ({}, False),
    ],
)
def test_has_output_block(document: dict[str, Any], expected: bool) -> None:
    """Any version of the output block counts; other blocks and an empty document do not."""
    assert has_output_block(document) is expected
