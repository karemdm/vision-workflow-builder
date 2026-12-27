"""Errors of the workflow engine, each with a stable machine-readable code and the ids involved."""

from collections.abc import Sequence
from dataclasses import dataclass
from enum import StrEnum


class WorkflowErrorCode(StrEnum):
    """Stable codes the API and the editor use to explain a refused workflow or a failed run."""

    INVALID_DOCUMENT = "workflow_invalid_document"
    SCHEMA_TOO_NEW = "workflow_schema_too_new"
    NO_MIGRATION_PATH = "workflow_no_migration_path"
    INVALID_BLOCK_REF = "workflow_invalid_block_ref"
    INVALID_BLOCK_SPEC = "workflow_invalid_block_spec"
    DUPLICATE_BLOCK = "workflow_duplicate_block"
    DUPLICATE_MIGRATOR = "workflow_duplicate_migrator"
    UNKNOWN_BLOCK = "workflow_unknown_block"
    DUPLICATE_NODE_ID = "workflow_duplicate_node_id"
    DUPLICATE_EDGE_ID = "workflow_duplicate_edge_id"
    UNKNOWN_NODE = "workflow_unknown_node"
    UNKNOWN_PORT = "workflow_unknown_port"
    KIND_MISMATCH = "workflow_kind_mismatch"
    INPUT_ALREADY_CONNECTED = "workflow_input_already_connected"
    DUPLICATE_CONNECTION = "workflow_duplicate_connection"
    REQUIRED_INPUT_MISSING = "workflow_required_input_missing"
    INVALID_PARAMS = "workflow_invalid_params"
    CYCLE = "workflow_cycle"
    DUPLICATE_CLASS = "workflow_duplicate_class"
    UNKNOWN_CLASS = "workflow_unknown_class"
    EMPTY_CLASS_SET = "workflow_empty_class_set"
    UNEXPECTED_CLASS_SET = "workflow_unexpected_class_set"
    CLASS_NOT_IN_UPSTREAM = "workflow_class_not_in_upstream"
    MODEL_NOT_FOUND = "workflow_model_not_found"
    CLASS_SET_TOO_LONG = "workflow_class_set_too_long"
    MODEL_TASK_MISMATCH = "workflow_model_task_mismatch"
    PROMPT_NOT_IN_MODEL = "workflow_prompt_not_in_model"
    BLOCK_RULE = "workflow_block_rule"
    BLOCK_LIMIT_EXCEEDED = "workflow_block_limit_exceeded"
    MISSING_SOURCE_VALUE = "workflow_missing_source_value"
    MISSING_MODEL_VERSION = "workflow_missing_model_version"
    BLOCK_FAILED = "workflow_block_failed"
    INVALID_BLOCK_OUTPUT = "workflow_invalid_block_output"
    DEGENERATE_TRANSFORM = "workflow_degenerate_transform"
    INVALID_GEOMETRY = "workflow_invalid_geometry"


@dataclass(frozen=True)
class ValidationIssue:
    """One problem found in a workflow, located by node, edge and port when they apply.

    Attributes:
        code: Stable code that identifies the kind of problem.
        message: Human-readable explanation in plain English.
        node_id: Node the problem is about, if any.
        edge_id: Edge the problem is about, if any.
        port: Port name the problem is about, if any.
        param: Parameter path the problem is about (dotted for nested values), if any.
        rule: Stable machine key of the block rule that failed, if any (for example ``min_le_max``).
    """

    code: WorkflowErrorCode
    message: str
    node_id: str | None = None
    edge_id: str | None = None
    port: str | None = None
    param: str | None = None
    rule: str | None = None

    @property
    def params(self) -> dict[str, str]:
        """Describe the optional ``param`` and ``rule`` for a client that translates the message.

        Returns:
            A dict with only the keys that are set (empty when neither is).
        """
        return {
            key: value for key, value in (("param", self.param), ("rule", self.rule)) if value is not None
        }


class WorkflowError(Exception):
    """A workflow operation was refused or a block failed while running.

    Attributes:
        code: Stable code that identifies the kind of error.
        message: Human-readable explanation in plain English.
        node_id: Node the error is about, if any.
        edge_id: Edge the error is about, if any.
    """

    def __init__(
        self,
        code: WorkflowErrorCode,
        message: str,
        *,
        node_id: str | None = None,
        edge_id: str | None = None,
    ) -> None:
        """Create the error.

        Args:
            code: Stable code that identifies the kind of error.
            message: Human-readable explanation in plain English.
            node_id: Node the error is about, if any.
            edge_id: Edge the error is about, if any.
        """
        super().__init__(f"{code}: {message}")
        self.code = code
        self.message = message
        self.node_id = node_id
        self.edge_id = edge_id


class WorkflowValidationError(WorkflowError):
    """A workflow failed validation; every issue found is attached.

    Attributes:
        issues: The problems found, in a stable order.
    """

    def __init__(self, issues: Sequence[ValidationIssue]) -> None:
        """Create the error from the issues found.

        Args:
            issues: The problems found; must not be empty.

        Raises:
            ValueError: If ``issues`` is empty.
        """
        if not issues:
            raise ValueError("a validation error needs at least one issue")
        first = issues[0]
        summary = first.message if len(issues) == 1 else f"{first.message} (and {len(issues) - 1} more)"
        super().__init__(first.code, summary, node_id=first.node_id, edge_id=first.edge_id)
        self.issues = tuple(issues)
