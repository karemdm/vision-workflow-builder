"""Tests for vision_workflow_builder.workflow.templates.catalog."""

import json
from pathlib import Path
from typing import Any

import pytest

import vision_workflow_builder.workflow.templates.catalog as catalog_module
from vision_workflow_builder.workflow.blocks import builtin_registry
from vision_workflow_builder.workflow.classes import ClassCatalog
from vision_workflow_builder.workflow.errors import WorkflowError, WorkflowErrorCode
from vision_workflow_builder.workflow.registry import BlockRegistry
from vision_workflow_builder.workflow.spec import BlockRef
from vision_workflow_builder.workflow.templates import (
    TemplateCatalog,
    WorkflowTemplate,
    load_templates,
)
from vision_workflow_builder.workflow.validation import validate_workflow

TEMPLATES = load_templates()
SETUP_CODES = {WorkflowErrorCode.EMPTY_CLASS_SET, WorkflowErrorCode.BLOCK_RULE}
"""Issues a template may report until a person chooses a model and classes."""


def template_data(template_id: str = "demo", order: int = 1) -> dict[str, Any]:
    """Build a minimal template file content.

    Args:
        template_id: Template id.
        order: Catalog order.

    Returns:
        The decoded file content.
    """
    document = {"schema_version": 1, "nodes": [{"id": "in", "block": "input@1"}], "edges": []}
    return {"id": template_id, "order": order, "document": document}


def test_the_three_usable_templates_ship_in_order() -> None:
    """Detect objects, Small objects and Blank canvas are the templates that exist today."""
    assert [(t.id, t.order) for t in TEMPLATES] == [("detect", 2), ("smallObjects", 3), ("blank", 8)]
    assert [t.recommended for t in TEMPLATES] == [True, False, False]


@pytest.mark.parametrize("template", TEMPLATES, ids=lambda t: t.id)
def test_template_validates_except_for_setup(template: WorkflowTemplate) -> None:
    """Only setup issues are allowed, on the nodes the template lists as needing setup."""
    issues = validate_workflow(template.workflow(), builtin_registry(), ClassCatalog())
    assert {issue.code for issue in issues} <= SETUP_CODES
    assert {issue.node_id for issue in issues} <= {slot.node for slot in template.setup}
    assert (not issues) == (not template.setup)


def test_blank_canvas_is_fully_valid() -> None:
    """Blank is saved as version 1, so it has no issue and nothing to set up."""
    blank = next(t for t in TEMPLATES if t.id == "blank")
    assert validate_workflow(blank.workflow(), builtin_registry(), ClassCatalog()) == []
    assert blank.setup == ()


@pytest.mark.parametrize("template", TEMPLATES, ids=lambda t: t.id)
def test_files_are_canonical_and_nodes_unique(template: WorkflowTemplate) -> None:
    """Each file is stable JSON named after its id, with unique node ids."""
    path = Path(catalog_module.__file__).with_name(f"{template.id}.json")
    assert (
        path.read_text(encoding="utf-8")
        == json.dumps(template.model_dump(mode="json"), indent=2, sort_keys=True) + "\n"
    )
    ids = [node.id for node in template.workflow().nodes]
    assert len(set(ids)) == len(ids)


def test_all_blocks_available_in_the_builtin_registry() -> None:
    """The built-in registry has every block of the shipped templates."""
    entries = TemplateCatalog().entries(builtin_registry())
    assert all(entry.available and entry.missing_blocks == () for entry in entries)


def test_missing_blocks_make_a_template_unavailable() -> None:
    """A registry without Slice reports it for Small objects only."""
    registry = BlockRegistry(block for block in builtin_registry() if block.spec.ref.type != "slice")
    entries = {entry.template.id: entry for entry in TemplateCatalog().entries(registry)}
    assert not entries["smallObjects"].available
    assert entries["smallObjects"].missing_blocks == (BlockRef("slice", 1),)
    assert entries["detect"].available


@pytest.mark.parametrize(
    ("files", "message"),
    [
        ({"demo.json": "not json"}, "template file demo.json is invalid"),
        ({"demo.json": {"id": "demo"}}, "template file demo.json is invalid"),
        ({"other.json": template_data()}, "holds id 'demo'"),
        ({"a.json": template_data("a", 1), "b.json": template_data("b", 1)}, "must be unique"),
    ],
    ids=["not-json", "missing-fields", "id-differs-from-file", "duplicate-order"],
)
def test_load_refuses_bad_files(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, files: dict[str, Any], message: str
) -> None:
    """Malformed, misnamed or clashing template files are refused with a clear message."""
    for name, content in files.items():
        text = content if isinstance(content, str) else json.dumps(content)
        (tmp_path / name).write_text(text, encoding="utf-8")
    (tmp_path / "readme.txt").write_text("ignored", encoding="utf-8")
    monkeypatch.setattr(catalog_module.resources, "files", lambda _package: tmp_path)
    with pytest.raises(WorkflowError, match=message):
        load_templates()


def test_catalog_accepts_given_templates() -> None:
    """Templates can be passed in instead of read from the package."""
    template = WorkflowTemplate.model_validate(template_data())
    entries = TemplateCatalog((template,)).entries(builtin_registry())
    assert [entry.template.id for entry in entries] == ["demo"]
