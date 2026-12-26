"""Tests for vision_workflow_builder.web.api.workflow_templates."""

from typing import Any

from fastapi.testclient import TestClient

from vision_workflow_builder.core.config import Settings
from vision_workflow_builder.web.app import create_app
from vision_workflow_builder.workflow.blocks import builtin_registry
from vision_workflow_builder.workflow.registry import BlockRegistry


def fetch_items(registry: BlockRegistry | None = None) -> list[dict[str, Any]]:
    """Call the endpoint.

    Args:
        registry: Block registry of the app; the built-in one when omitted.

    Returns:
        The catalog items.
    """
    client = TestClient(create_app(Settings(), blocks=registry), base_url="http://localhost")
    response = client.get("/api/v1/workflow-templates")
    assert response.status_code == 200
    items: list[dict[str, Any]] = response.json()["items"]
    return items


def test_lists_templates_with_keys_document_and_setup() -> None:
    """Ids, order, i18n keys, document and setup slots of each template."""
    items = fetch_items()
    assert [item["id"] for item in items] == ["detect", "smallObjects", "blank"]
    detect = items[0]
    assert detect["recommended"] is True
    assert detect["name_key"] == "wizard.templates.detect.name"
    assert detect["summary_key"] == "wizard.templates.detect.summary"
    assert detect["example_key"] == "wizard.templates.detect.example"
    assert detect["document"]["schema_version"] == 1
    assert detect["setup"] == [
        {"node": "detect", "kind": "model"},
        {"node": "detect", "kind": "class_set"},
    ]
    assert items[2]["setup"] == []
    assert all(item["available"] and item["missing_blocks"] == [] for item in items)


def test_reports_missing_blocks_by_ref_and_name_key() -> None:
    """A registry without Slice makes Small objects unavailable and names the block."""
    registry = BlockRegistry(block for block in builtin_registry() if block.spec.ref.type != "slice")
    small = next(item for item in fetch_items(registry) if item["id"] == "smallObjects")
    assert small["available"] is False
    assert small["missing_blocks"] == [{"ref": "slice@1", "name_key": "workflowEditor.blocks.slice.name"}]
