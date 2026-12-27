"""Problems found in a pipeline document, each with a stable code and the ids it is about.

The pipeline owns its issue type and codes (docs/design/13-slice1-contracts.md §7.2, §8.1); it never
reuses the workflow engine's. The canvas translates each code under ``canvas.issues.<code>``.
"""

from collections.abc import Sequence
from dataclasses import asdict, dataclass
from enum import StrEnum


class PipelineIssueCode(StrEnum):
    """Stable codes the API and the canvas use to explain what is wrong with a pipeline document."""

    INVALID_DOCUMENT = "pipeline_invalid_document"
    SCHEMA_TOO_NEW = "pipeline_schema_too_new"
    DUPLICATE_NODE_ID = "pipeline_duplicate_node_id"
    DUPLICATE_EDGE_ID = "pipeline_duplicate_edge_id"
    UNKNOWN_BLOCK = "pipeline_unknown_block"
    UNKNOWN_NODE = "pipeline_unknown_node"
    UNKNOWN_PORT = "pipeline_unknown_port"
    DUPLICATE_LINK = "pipeline_duplicate_link"
    CYCLE = "pipeline_cycle"
    PORT_KIND_MISMATCH = "port_kind_mismatch"
    PORT_SINGLE_LINK = "port_single_link"


@dataclass(frozen=True)
class PipelineIssue:
    """One problem of a pipeline document, located by node, edge, port or field when they apply.

    Attributes:
        code: Stable code that identifies the kind of problem.
        message: Plain English explanation (the canvas shows its own translation of the code).
        node_id: Node the problem is about, if any.
        edge_id: Edge the problem is about, if any.
        port: Port name the problem is about, if any.
        field: Dotted path of the document field the problem is about, if any.
    """

    code: PipelineIssueCode
    message: str
    node_id: str | None = None
    edge_id: str | None = None
    port: str | None = None
    field: str | None = None

    def to_json(self) -> dict[str, str | None]:
        """Describe the issue for the API.

        Returns:
            ``{code, message, node_id, edge_id, port, field}`` with the code as text.
        """
        return {**asdict(self), "code": str(self.code)}


class PipelineDocumentError(Exception):
    """A pipeline document could not be read; every problem found is attached.

    Attributes:
        issues: The problems found, in a stable order.
    """

    def __init__(self, issues: Sequence[PipelineIssue]) -> None:
        """Create the error from the problems found.

        Args:
            issues: The problems found; must not be empty.

        Raises:
            ValueError: If ``issues`` is empty.
        """
        if not issues:
            raise ValueError("a pipeline document error needs at least one issue")
        super().__init__(f"{issues[0].code}: {issues[0].message}")
        self.issues = tuple(issues)
