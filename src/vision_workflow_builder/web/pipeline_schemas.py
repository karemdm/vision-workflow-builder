"""Response schemas of the canvas (pipeline) endpoints."""

from vision_workflow_builder.pipeline.issues import PipelineIssue
from vision_workflow_builder.web.schemas import StrictModel


class PipelineIssueResponse(StrictModel):
    """One problem found in a canvas document.

    Attributes:
        code: Pipeline issue code, e.g. ``pipeline_cycle`` or ``port_kind_mismatch``.
        message: Plain English explanation (the canvas shows its own translation of the code).
        node_id: Node the problem is about, if any.
        edge_id: Edge the problem is about, if any.
        port: Port the problem is about, if any.
        field: Dotted path of the document field the problem is about, if any.
    """

    code: str
    message: str
    node_id: str | None = None
    edge_id: str | None = None
    port: str | None = None
    field: str | None = None

    @classmethod
    def from_issue(cls, issue: PipelineIssue) -> "PipelineIssueResponse":
        """Convert a pipeline issue.

        Args:
            issue: The issue.

        Returns:
            The response item.
        """
        return cls.model_validate(issue.to_json())


class PipelineValidateResponse(StrictModel):
    """Result of validating a canvas document.

    Attributes:
        valid: Whether no issue was found.
        issues: Every issue found.
    """

    valid: bool
    issues: list[PipelineIssueResponse]
