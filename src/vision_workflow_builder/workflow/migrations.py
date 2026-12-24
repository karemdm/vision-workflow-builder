"""Migrator registries (docs/design/02-workflow-engine.md §8).

Two kinds of migration exist. **Schema migrations** upgrade a whole workflow JSON document from one
``schema_version`` to the next; they run when a document is loaded. **Parameter migrators** upgrade
the saved parameters of one block type from one version to the next; they run only when a workflow
is explicitly upgraded, which creates a new workflow version, because a new block version never
changes old workflow versions or their cached outputs.
"""

import copy
from collections.abc import Callable, Mapping
from typing import Any

from pydantic import JsonValue

from vision_workflow_builder.workflow.errors import WorkflowError, WorkflowErrorCode
from vision_workflow_builder.workflow.freezing import thaw
from vision_workflow_builder.workflow.graph import Workflow
from vision_workflow_builder.workflow.registry import BlockRegistry
from vision_workflow_builder.workflow.spec import BlockRef

Params = dict[str, JsonValue]
ParamsMigration = Callable[[Params], Params]
DocumentMigration = Callable[[dict[str, Any]], dict[str, Any]]


class ParamsMigrators:
    """Upgrades of block parameters, one step per version."""

    def __init__(self) -> None:
        """Create an empty registry."""
        self._steps: dict[tuple[str, int], ParamsMigration] = {}

    def register(self, block_type: str, from_version: int, migration: ParamsMigration) -> None:
        """Add the step that upgrades parameters from ``from_version`` to ``from_version + 1``.

        Args:
            block_type: Block type name.
            from_version: Version the step starts from.
            migration: Pure function from old parameters to new ones.

        Raises:
            WorkflowError: ``DUPLICATE_MIGRATOR`` if the step is already registered.
        """
        key = (block_type, from_version)
        if key in self._steps:
            raise WorkflowError(
                WorkflowErrorCode.DUPLICATE_MIGRATOR, f"{block_type}@{from_version} already has a migrator"
            )
        self._steps[key] = migration

    def upgrade(self, ref: BlockRef, params: Mapping[str, JsonValue], target_version: int) -> Params:
        """Upgrade parameters step by step.

        Args:
            ref: Block and version the parameters were saved with.
            params: Saved parameters (never modified: every step gets its own deep copy).
            target_version: Version to reach.

        Returns:
            Parameters for ``target_version``.

        Raises:
            WorkflowError: ``NO_MIGRATION_PATH`` if a step is missing or the target is older.
        """
        if target_version < ref.version:
            raise WorkflowError(
                WorkflowErrorCode.NO_MIGRATION_PATH, f"cannot downgrade {ref} to version {target_version}"
            )
        current: Params = thaw(params)
        for version in range(ref.version, target_version):
            step = self._steps.get((ref.type, version))
            if step is None:
                raise WorkflowError(
                    WorkflowErrorCode.NO_MIGRATION_PATH,
                    f"no migrator from {ref.type}@{version} to {ref.type}@{version + 1}",
                )
            current = step(thaw(current))
        return current


def upgrade_workflow(workflow: Workflow, registry: BlockRegistry, migrators: ParamsMigrators) -> Workflow:
    """Move every node to the newest registered version of its block type.

    Args:
        workflow: The workflow (not modified).
        registry: Known block types.
        migrators: Parameter migrators.

    Returns:
        A new workflow whose nodes pin the newest versions, with migrated parameters.

    Raises:
        WorkflowError: ``UNKNOWN_BLOCK`` for an unregistered type, ``NO_MIGRATION_PATH`` for a
            missing step (with the node id).
    """
    nodes = []
    for node in workflow.nodes:
        latest = registry.latest(node.block.type)
        if latest.version <= node.block.version:
            nodes.append(node)
            continue
        try:
            params = migrators.upgrade(node.block, node.params, latest.version)
        except WorkflowError as error:
            raise WorkflowError(error.code, error.message, node_id=node.id) from error
        nodes.append(node.model_copy(update={"block": latest, "params": params}))
    return workflow.model_copy(update={"nodes": tuple(nodes)})


class SchemaMigrations:
    """Upgrades of the workflow JSON document, one step per schema version."""

    def __init__(self, current_version: int) -> None:
        """Create an empty registry.

        Args:
            current_version: Schema version the code reads and writes.
        """
        self.current_version = current_version
        self._steps: dict[int, DocumentMigration] = {}

    def register(self, from_version: int, migration: DocumentMigration) -> None:
        """Add the step from ``from_version`` to ``from_version + 1``.

        Args:
            from_version: Schema version the step starts from.
            migration: Pure function from the old document to the new one (without
                ``schema_version``, which the registry sets).

        Raises:
            WorkflowError: ``DUPLICATE_MIGRATOR`` if the step is already registered.
        """
        if from_version in self._steps:
            raise WorkflowError(
                WorkflowErrorCode.DUPLICATE_MIGRATOR, f"schema version {from_version} already has a migrator"
            )
        self._steps[from_version] = migration

    def migrate(self, document: dict[str, Any]) -> dict[str, Any]:
        """Upgrade a document to the current schema version.

        Args:
            document: Decoded workflow JSON with an integer ``schema_version`` (never modified: every
                step gets its own deep copy).

        Returns:
            The document at the current version.

        Raises:
            WorkflowError: ``INVALID_DOCUMENT`` for a missing or bad version, ``SCHEMA_TOO_NEW`` for
                a document written by newer code, ``NO_MIGRATION_PATH`` for a missing step.
        """
        version = document.get("schema_version")
        if not isinstance(version, int) or isinstance(version, bool) or version < 1:
            raise WorkflowError(
                WorkflowErrorCode.INVALID_DOCUMENT,
                f"schema_version must be a positive integer, got {version!r}",
            )
        if version > self.current_version:
            raise WorkflowError(
                WorkflowErrorCode.SCHEMA_TOO_NEW,
                f"workflow schema {version} is newer than {self.current_version}; update the application",
            )
        current = copy.deepcopy(document)
        for step_version in range(version, self.current_version):
            step = self._steps.get(step_version)
            if step is None:
                raise WorkflowError(
                    WorkflowErrorCode.NO_MIGRATION_PATH, f"no migration from workflow schema {step_version}"
                )
            current = {**step(copy.deepcopy(current)), "schema_version": step_version + 1}
        return current
