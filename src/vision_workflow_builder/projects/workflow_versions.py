"""Save and read the versions of a project's workflow (item graph).

A version is the workflow document in its canonical form (current schema, migrated on save) with its
content hash; numbering, equal-hash reuse, the base check and listing come from
:mod:`vision_workflow_builder.projects.versioned_documents`. A save can be checked against the block
registry so that only valid graphs are stored.
"""

from functools import partial
from typing import Any

from sqlalchemy.orm import Session

from vision_workflow_builder.projects.errors import ProjectError, ProjectErrorCode
from vision_workflow_builder.projects.models import Clock, DocumentVersionView
from vision_workflow_builder.projects.versioned_documents import (
    BaseCheck,
    BaseNumber,
    DocumentKind,
    VersionedDocumentService,
)
from vision_workflow_builder.projects.workflow_validation import WorkflowValidationService
from vision_workflow_builder.storage.base import utc_now
from vision_workflow_builder.storage.workflow_tables import WorkflowVersion
from vision_workflow_builder.workflow.errors import ValidationIssue, WorkflowError
from vision_workflow_builder.workflow.graph import Workflow
from vision_workflow_builder.workflow.hashing import canonical_json
from vision_workflow_builder.workflow.registry import BlockRegistry
from vision_workflow_builder.workflow.serialization import (
    load_workflow,
    workflow_hash,
    workflow_to_document,
)


def issue_params(issue: ValidationIssue) -> dict[str, object]:
    """Describe a validation issue with the keys of the validate endpoint's items.

    Args:
        issue: The issue.

    Returns:
        A JSON-ready dict with ``code``, ``message``, ``node_id``, ``edge_id``, ``port`` and ``params``.
    """
    return {
        "code": issue.code.value,
        "message": issue.message,
        "node_id": issue.node_id,
        "edge_id": issue.edge_id,
        "port": issue.port,
        "params": issue.params,
    }


def parse_workflow(document: object) -> Workflow:
    """Parse a document with the workflow engine (older schema versions are migrated).

    Args:
        document: Decoded JSON value sent by the client.

    Returns:
        The parsed workflow.

    Raises:
        ProjectError: With ``VALIDATION`` when it does not parse as a workflow document.
    """
    try:
        workflow = load_workflow(canonical_json(document))
    except (ValueError, TypeError) as error:
        raise ProjectError(
            ProjectErrorCode.VALIDATION, f"not a valid workflow document: {error}", {"field": "document"}
        ) from error
    except WorkflowError as error:
        raise ProjectError(
            ProjectErrorCode.VALIDATION,
            error.message,
            {"field": "document", "workflow_code": error.code.value},
        ) from error
    return workflow


def canonical_workflow(document: object) -> tuple[dict[str, Any], str]:
    """Read a workflow document into its canonical form and content hash.

    Args:
        document: Decoded JSON value sent by the client.

    Returns:
        The document in the current schema and its hash.

    Raises:
        ProjectError: With ``VALIDATION`` when it does not parse as a workflow document.
    """
    workflow = parse_workflow(document)
    return workflow_to_document(workflow), workflow_hash(workflow)


WORKFLOW_DOCUMENTS = DocumentKind(
    table=WorkflowVersion,
    noun="workflow",
    not_found=ProjectErrorCode.WORKFLOW_VERSION_NOT_FOUND,
    conflict=ProjectErrorCode.WORKFLOW_VERSION_CONFLICT,
    invalid=ProjectErrorCode.WORKFLOW_INVALID,
    canonicalize=canonical_workflow,
)
"""Workflow versions: the ``workflow_versions`` table and the ``workflow_*`` error codes."""


class WorkflowVersionService(VersionedDocumentService):
    """Business rules for workflow versions; every method takes the session of the caller.

    Writes must run on the write session of the single writer; the service never commits.
    """

    def __init__(self, clock: Clock = utc_now) -> None:
        """Create the service.

        Args:
            clock: Source of the current time (replaceable in tests).
        """
        super().__init__(WORKFLOW_DOCUMENTS, clock)
        self._validation = WorkflowValidationService()

    def save(
        self,
        session: Session,
        project_id: str,
        document: object,
        note: str | None = None,
        *,
        base_number: BaseNumber = BaseCheck.SKIP,
        registry: BlockRegistry | None = None,
    ) -> tuple[DocumentVersionView, bool]:
        """Save a workflow document as the next version of an active project.

        Args:
            session: Write session.
            project_id: Project identifier.
            document: Decoded workflow JSON document (older schema versions are migrated).
            note: Optional free-text note.
            base_number: Number of the version the draft started from, or ``None`` when it started
                from nothing (the first save). Leave it out to skip the check.
            registry: Block registry to validate the graph against; leave it out to store any
                document that parses.

        Returns:
            The version and whether it was created; ``False`` means the document equals the latest
            version, which is returned unchanged (its note is kept) whatever ``base_number`` is.

        Raises:
            ProjectError: With ``PROJECT_NOT_FOUND``, ``PROJECT_ARCHIVED``, ``VALIDATION`` (the
                document does not parse as a workflow, or the note is too long),
                ``WORKFLOW_VERSION_CONFLICT`` (the latest version is not ``base_number``) or
                ``WORKFLOW_INVALID`` (the graph has issues; they are in ``params["issues"]``).
        """
        validate = None if registry is None else partial(self.graph_issues, registry)
        return self.save_document(
            session, project_id, document, note, base_number=base_number, validate=validate
        )

    def graph_issues(
        self, registry: BlockRegistry, session: Session, project_id: str, document: object
    ) -> list[dict[str, Any]]:
        """List the graph issues of a workflow document as the validate endpoint describes them.

        Args:
            registry: Block types and versions the workflow may use.
            session: Read or write session.
            project_id: Project identifier.
            document: Decoded workflow JSON document.

        Returns:
            One ``issue_params`` dict per issue; empty for a valid graph.
        """
        return [
            issue_params(issue)
            for issue in self._validation.validate(session, project_id, document, registry)
        ]
