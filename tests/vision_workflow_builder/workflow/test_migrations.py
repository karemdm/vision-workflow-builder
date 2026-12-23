"""Tests for vision_workflow_builder.workflow.migrations."""

from typing import Any

import pytest
from tests.fixtures.workflow.blocks import ImageInput, NoParams, Slice, edge, node

from vision_workflow_builder.workflow.errors import WorkflowError, WorkflowErrorCode
from vision_workflow_builder.workflow.graph import Workflow
from vision_workflow_builder.workflow.migrations import (
    Params,
    ParamsMigrators,
    SchemaMigrations,
    upgrade_workflow,
)
from vision_workflow_builder.workflow.ports import PortKind, PortValueBase
from vision_workflow_builder.workflow.registry import BlockRegistry
from vision_workflow_builder.workflow.spec import (
    BlockCategory,
    BlockContext,
    BlockRef,
    BlockSpec,
    BlockType,
    PortSpec,
)


class SliceV3(BlockType[NoParams]):
    """Version 3 of slice, used only for its reference."""

    spec = BlockSpec(
        BlockRef("slice", 3),
        BlockCategory.PREPROCESS,
        NoParams,
        inputs=(PortSpec("image", PortKind.IMAGE),),
        outputs=(PortSpec("tiles", PortKind.TILES),),
    )

    def run(
        self, inputs: dict[str, PortValueBase], params: NoParams, context: BlockContext
    ) -> dict[str, PortValueBase]:
        """Not used."""
        raise AssertionError


def rename_tile_size(params: Params) -> Params:
    """Version 1 -> 2: ``tile_size`` becomes ``tile``.

    Args:
        params: Version 1 parameters.

    Returns:
        Version 2 parameters.
    """
    params["tile"] = params.pop("tile_size", 640)
    return params


def drop_overlap(params: Params) -> Params:
    """Version 2 -> 3: ``overlap`` is removed.

    Args:
        params: Version 2 parameters.

    Returns:
        Version 3 parameters.
    """
    params.pop("overlap", None)
    return params


def migrators() -> ParamsMigrators:
    """Build migrators for slice 1 -> 2 -> 3.

    Returns:
        The registry.
    """
    registry = ParamsMigrators()
    registry.register("slice", 1, rename_tile_size)
    registry.register("slice", 2, drop_overlap)
    return registry


def test_params_upgrade_chains_steps_without_mutating_input() -> None:
    """Steps run in order and the saved parameters are untouched."""
    saved: Params = {"tile_size": 512, "overlap": 0.1}
    assert migrators().upgrade(BlockRef("slice", 1), saved, 3) == {"tile": 512}
    assert saved == {"tile_size": 512, "overlap": 0.1}
    assert migrators().upgrade(BlockRef("slice", 3), {"tile": 1}, 3) == {"tile": 1}


def test_params_upgrade_errors() -> None:
    """Missing steps, downgrades and duplicate registrations are coded errors."""
    registry = migrators()
    with pytest.raises(WorkflowError) as missing:
        registry.upgrade(BlockRef("slice", 1), {}, 4)
    assert missing.value.code is WorkflowErrorCode.NO_MIGRATION_PATH
    with pytest.raises(WorkflowError) as downgrade:
        registry.upgrade(BlockRef("slice", 3), {}, 1)
    assert downgrade.value.code is WorkflowErrorCode.NO_MIGRATION_PATH
    with pytest.raises(WorkflowError) as duplicate:
        registry.register("slice", 1, drop_overlap)
    assert duplicate.value.code is WorkflowErrorCode.DUPLICATE_MIGRATOR


def test_upgrade_workflow_moves_nodes_to_latest() -> None:
    """Old nodes move to the newest version with migrated parameters; others are kept."""
    workflow = Workflow(
        nodes=(node("in", "image_input@1"), node("s", "slice@1", {"tile_size": 320, "overlap": 0.5})),
        edges=(edge("e1", "in.image", "s.image"),),
    )
    registry = BlockRegistry([ImageInput(), Slice(), SliceV3()])
    upgraded = upgrade_workflow(workflow, registry, migrators())
    upgraded_slice = upgraded.node("s")
    assert upgraded_slice is not None
    assert upgraded_slice.block == BlockRef("slice", 3)
    assert upgraded_slice.params == {"tile": 320}
    assert upgraded.node("in") == workflow.node("in")
    assert workflow.nodes[1].block == BlockRef("slice", 1)


def test_upgrade_workflow_reports_the_node() -> None:
    """A missing step is reported on the node that needs it."""
    workflow = Workflow(nodes=(node("s", "slice@1"),))
    with pytest.raises(WorkflowError) as caught:
        upgrade_workflow(workflow, BlockRegistry([Slice(), SliceV3()]), ParamsMigrators())
    assert (caught.value.code, caught.value.node_id) == (WorkflowErrorCode.NO_MIGRATION_PATH, "s")


def add_label(document: dict[str, Any]) -> dict[str, Any]:
    """Schema 1 -> 2 for tests: add a ``label`` field.

    Args:
        document: Version 1 document.

    Returns:
        Version 2 document.
    """
    return {**document, "label": "untitled"}


def test_schema_migrations() -> None:
    """Documents are migrated step by step and the version is set by the registry."""
    schema = SchemaMigrations(current_version=2)
    schema.register(1, add_label)
    original = {"schema_version": 1, "nodes": []}
    assert schema.migrate(original) == {"schema_version": 2, "nodes": [], "label": "untitled"}
    assert original == {"schema_version": 1, "nodes": []}
    assert schema.migrate({"schema_version": 2}) == {"schema_version": 2}


@pytest.mark.parametrize(
    ("document", "code"),
    [
        ({}, WorkflowErrorCode.INVALID_DOCUMENT),
        ({"schema_version": "1"}, WorkflowErrorCode.INVALID_DOCUMENT),
        ({"schema_version": True}, WorkflowErrorCode.INVALID_DOCUMENT),
        ({"schema_version": 0}, WorkflowErrorCode.INVALID_DOCUMENT),
        ({"schema_version": 4}, WorkflowErrorCode.SCHEMA_TOO_NEW),
        ({"schema_version": 1}, WorkflowErrorCode.NO_MIGRATION_PATH),
    ],
)
def test_schema_migration_errors(document: dict[str, Any], code: WorkflowErrorCode) -> None:
    """Bad versions, newer documents and missing steps are coded errors."""
    with pytest.raises(WorkflowError) as caught:
        SchemaMigrations(current_version=3).migrate(document)
    assert caught.value.code is code


def test_duplicate_schema_step() -> None:
    """A schema step is registered once."""
    schema = SchemaMigrations(current_version=2)
    schema.register(1, add_label)
    with pytest.raises(WorkflowError) as caught:
        schema.register(1, add_label)
    assert caught.value.code is WorkflowErrorCode.DUPLICATE_MIGRATOR


def edit_nested(params: Params) -> Params:
    """Edit a nested value in place, as a careless migrator would.

    Args:
        params: Parameters to edit.

    Returns:
        The same parameters.
    """
    params["box"]["size"].append(3)  # type: ignore[index, union-attr]
    return params


def test_migrators_never_change_nested_values_of_the_caller() -> None:
    """Nested edits by a step reach a deep copy, for parameters and for documents."""
    registry = ParamsMigrators()
    registry.register("slice", 1, edit_nested)
    saved: Params = {"box": {"size": [1, 2]}}
    assert registry.upgrade(BlockRef("slice", 1), saved, 2) == {"box": {"size": [1, 2, 3]}}
    assert saved == {"box": {"size": [1, 2]}}
    schema = SchemaMigrations(current_version=2)
    schema.register(1, lambda document: edit_nested(document))
    document = {"schema_version": 1, "box": {"size": [1, 2]}}
    assert schema.migrate(document)["box"] == {"size": [1, 2, 3]}
    assert document == {"schema_version": 1, "box": {"size": [1, 2]}}
