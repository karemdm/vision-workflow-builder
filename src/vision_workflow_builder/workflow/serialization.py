"""Workflow version JSON (``workflow.json``): schema-versioned, stable text, migrated on load.

Document shape (schema version 1)::

    {
      "schema_version": 1,
      "nodes": [{"id": "det", "block": "detect@1", "params": {...}, "class_set": ["vehicle"], "ui": {}}],
      "edges": [{"id": "e1", "source": {"node": "in", "port": "image"},
                 "target": {"node": "det", "port": "image"}}]
    }
"""

import json
from collections.abc import Mapping
from typing import Any

from pydantic import ValidationError

from vision_workflow_builder.workflow.errors import WorkflowError, WorkflowErrorCode
from vision_workflow_builder.workflow.graph import Workflow
from vision_workflow_builder.workflow.hashing import hash_json
from vision_workflow_builder.workflow.migrations import SchemaMigrations

WORKFLOW_SCHEMA_VERSION = 1
"""Schema version this code reads and writes."""

DEFAULT_SCHEMA_MIGRATIONS = SchemaMigrations(WORKFLOW_SCHEMA_VERSION)

MAX_DOCUMENT_CHARS = 8 * 1024 * 1024
"""Longest workflow document accepted, in characters."""


def reject_constant(name: str) -> None:
    """Refuse ``NaN``, ``Infinity`` and ``-Infinity`` in a document (they are not JSON).

    Args:
        name: The constant found.

    Raises:
        ValueError: Always.
    """
    raise ValueError(f"{name} is not allowed in a workflow document")


"""Registered document migrations (none yet: version 1 is the first released schema)."""


def workflow_to_document(workflow: Workflow) -> dict[str, Any]:
    """Convert a workflow to its JSON document.

    Args:
        workflow: The workflow.

    Returns:
        The document, with ``schema_version``.
    """
    return {"schema_version": WORKFLOW_SCHEMA_VERSION, **workflow.model_dump(mode="json")}


def workflow_from_document(
    document: Mapping[str, Any], migrations: SchemaMigrations = DEFAULT_SCHEMA_MIGRATIONS
) -> Workflow:
    """Build a workflow from its JSON document, migrating older schema versions.

    Args:
        document: Decoded JSON document.
        migrations: Schema migrations to apply.

    Returns:
        The workflow.

    Raises:
        WorkflowError: ``INVALID_DOCUMENT`` if the document is malformed, or a migration error.
    """
    migrated = migrations.migrate(dict(document))
    migrated.pop("schema_version")
    try:
        return Workflow.model_validate(migrated)
    except ValidationError as error:
        first = error.errors()[0]
        location = ".".join(str(part) for part in first["loc"])
        raise WorkflowError(
            WorkflowErrorCode.INVALID_DOCUMENT,
            f"invalid workflow document at {location or '(root)'}: {first['msg']} "
            f"({error.error_count()} error(s))",
        ) from error


def dump_workflow(workflow: Workflow) -> str:
    """Write a workflow as stable, human-readable JSON (sorted keys, two-space indent).

    Args:
        workflow: The workflow.

    Returns:
        The JSON text, ending with a newline.
    """
    document = workflow_to_document(workflow)
    return json.dumps(document, indent=2, sort_keys=True, ensure_ascii=False, allow_nan=False) + "\n"


def load_workflow(text: str, migrations: SchemaMigrations = DEFAULT_SCHEMA_MIGRATIONS) -> Workflow:
    """Read a workflow from JSON text.

    Args:
        text: JSON text.
        migrations: Schema migrations to apply.

    Returns:
        The workflow.

    Raises:
        WorkflowError: ``INVALID_DOCUMENT`` if the text is too long, not a JSON object, malformed,
            nested too deeply, or holds ``NaN``/``Infinity`` or a huge integer; or a migration error.
    """
    if len(text) > MAX_DOCUMENT_CHARS:
        raise WorkflowError(
            WorkflowErrorCode.INVALID_DOCUMENT, f"document longer than {MAX_DOCUMENT_CHARS} characters"
        )
    try:
        document = json.loads(text, parse_constant=reject_constant)
    except (ValueError, RecursionError) as error:
        raise WorkflowError(WorkflowErrorCode.INVALID_DOCUMENT, f"not valid JSON: {error}") from error
    if not isinstance(document, dict):
        raise WorkflowError(WorkflowErrorCode.INVALID_DOCUMENT, "a workflow document is a JSON object")
    return workflow_from_document(document, migrations)


def workflow_hash(workflow: Workflow) -> str:
    """Hash a workflow's canonical document (identifies a saved workflow version's content).

    Args:
        workflow: The workflow.

    Returns:
        The SHA-256 digest.
    """
    return hash_json(workflow_to_document(workflow))
