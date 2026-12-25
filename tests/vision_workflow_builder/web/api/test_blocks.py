"""Tests for vision_workflow_builder.web.api.blocks."""

from typing import Any

import pytest
from fastapi.testclient import TestClient

from vision_workflow_builder.core.config import Settings
from vision_workflow_builder.web.app import create_app
from vision_workflow_builder.workflow.blocks import builtin_registry

BLOCKS = list(builtin_registry())


def fetch_items() -> list[dict[str, Any]]:
    """Call the endpoint.

    Returns:
        The catalog items.
    """
    client = TestClient(create_app(Settings()), base_url="http://localhost")
    response = client.get("/api/v1/blocks")
    assert response.status_code == 200
    items: list[dict[str, Any]] = response.json()["items"]
    return items


def test_every_builtin_block_is_listed_in_order() -> None:
    """The catalog holds each registered block, ordered by reference."""
    assert [item["ref"] for item in fetch_items()] == [str(b.spec.ref) for b in BLOCKS]


@pytest.mark.parametrize("block", BLOCKS, ids=lambda b: str(b.spec.ref))
def test_item_describes_ports_and_schema(block: Any) -> None:
    """Ports, gate, metadata and a schema that validates the default parameters."""
    spec = block.spec
    item = next(i for i in fetch_items() if i["ref"] == str(spec.ref))
    assert item["type"] == spec.ref.type
    assert item["version"] == spec.ref.version
    assert item["category"] == spec.category.value
    assert item["outputs"] == [
        {"name": p.name, "kind": p.kind.value, "required": True, "multiple": False} for p in spec.outputs
    ]
    declared = [
        {"name": p.name, "kind": p.kind.value, "required": p.required, "multiple": p.multiple}
        for p in spec.inputs
    ]
    assert item["inputs"] == [
        *declared,
        {"name": "when", "kind": "boolean", "required": False, "multiple": False},
    ]
    assert item["params_schema"] == spec.params_schema()
    assert item["name_key"].endswith(f"{spec.ref.type}.name")
    assert item["help_key"].endswith(f"{spec.ref.type}.help")
    assert item["icon"]
    assert item["device"] in {"cpu", "gpu", "any"}
    assert item["class_slot"] is spec.class_slot
    assert item["max_per_workflow"] == spec.max_per_workflow
    spec.params_model.model_validate({})


def test_block_limits_are_exposed_and_only_input_is_limited() -> None:
    """``max_per_workflow`` is ``null`` when unlimited; Input and Output allow one; Stitch takes many."""
    items = {item["ref"]: item for item in fetch_items()}
    assert {ref for ref, item in items.items() if item["max_per_workflow"] is not None} == {
        "input@1",
        "output@1",
    }
    assert items["input@1"]["max_per_workflow"] == items["output@1"]["max_per_workflow"] == 1
    stitch_inputs = {port["name"]: port["multiple"] for port in items["stitch@1"]["inputs"]}
    assert stitch_inputs["detections"] is True and stitch_inputs["tiles"] is False
