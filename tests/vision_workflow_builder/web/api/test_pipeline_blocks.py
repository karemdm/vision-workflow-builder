"""Tests for vision_workflow_builder.web.api.pipeline_blocks."""

import json
from pathlib import Path

from fastapi.testclient import TestClient

from vision_workflow_builder.core.config import Settings
from vision_workflow_builder.web.app import create_app

FRONTEND_FIXTURE = Path(__file__).parents[4] / "frontend" / "tests" / "fixtures" / "pipeline-blocks.json"
"""The canvas block catalogue the frontend tests use; a frontend rule test checks its i18n keys."""


def test_catalogue_equals_the_frontend_fixture() -> None:
    """The endpoint returns the catalogue the frontend fixture holds, entry for entry.

    When a block or its manifest changes, regenerate the fixture from the endpoint and add the new
    strings in en and pt.
    """
    client = TestClient(create_app(Settings()), base_url="http://localhost")
    response = client.get("/api/v1/blocks/pipeline")
    assert response.status_code == 200
    assert response.json() == json.loads(FRONTEND_FIXTURE.read_text(encoding="utf-8"))
