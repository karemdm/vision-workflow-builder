"""Save, read and validate the versions of a project's canvas (docs/design/13-slice1-contracts.md §2.3).

A canvas version is the pipeline document in its canonical form with its content hash (``ui``
included). Numbering, equal-hash reuse, the base check and listing come from
:mod:`vision_workflow_builder.projects.versioned_documents`. Every save is validated against the
ports of the known blocks: a document that does not read, or whose graph has issues, is refused with
``pipeline_invalid`` and the issues. A draft may be invalid: ``validate`` reports its issues without
saving. An unlinked required input is not an issue (a canvas is built step by step); it blocks only
running that block (docs/design/13-slice1-contracts.md §7.2).
"""

from collections.abc import Mapping
from typing import Any

from sqlalchemy.orm import Session

from vision_workflow_builder.pipeline.document import (
    PipelineDocument,
    document_hash,
    document_to_json,
    parse_document,
)
from vision_workflow_builder.pipeline.issues import PipelineDocumentError, PipelineIssue, PipelineIssueCode
from vision_workflow_builder.pipeline.validation import PortCatalog, validate_pipeline
from vision_workflow_builder.projects.errors import ProjectError, ProjectErrorCode
from vision_workflow_builder.projects.models import Clock, DocumentVersionView
from vision_workflow_builder.projects.service import load_project
from vision_workflow_builder.projects.versioned_documents import (
    BaseCheck,
    BaseNumber,
    DocumentKind,
    VersionedDocumentService,
)
from vision_workflow_builder.storage.base import utc_now
from vision_workflow_builder.storage.pipeline_tables import PipelineVersion

NOT_AN_OBJECT = PipelineIssue(PipelineIssueCode.INVALID_DOCUMENT, "a pipeline document must be a JSON object")
"""The issue of a document that is not a JSON object."""


def read_document(document: object) -> PipelineDocument:
    """Read a decoded pipeline document.

    Args:
        document: Decoded JSON value sent by the client.

    Returns:
        The document.

    Raises:
        PipelineDocumentError: When it is not an object or does not have the document's shape.
    """
    if not isinstance(document, Mapping):
        raise PipelineDocumentError([NOT_AN_OBJECT])
    return parse_document(document)


def invalid(issues: list[PipelineIssue]) -> ProjectError:
    """Build the refusal of a save whose document has issues.

    Args:
        issues: The issues found.

    Returns:
        ``PIPELINE_INVALID`` with the issues, as the validate endpoint describes them, in ``params``.
    """
    return ProjectError(
        ProjectErrorCode.PIPELINE_INVALID,
        f"the pipeline has {len(issues)} issue(s) and cannot be saved",
        {"issues": [issue.to_json() for issue in issues]},
    )


def canonical_pipeline(document: object) -> tuple[dict[str, Any], str]:
    """Read a pipeline document into its canonical form and content hash.

    Args:
        document: Decoded JSON value sent by the client.

    Returns:
        The document with every field written, and its hash.

    Raises:
        ProjectError: With ``PIPELINE_INVALID`` when it does not read; the shape issues are in
            ``params["issues"]``.
    """
    try:
        parsed = read_document(document)
    except PipelineDocumentError as error:
        raise invalid(list(error.issues)) from error
    return document_to_json(parsed), document_hash(parsed)


def document_issues(document: object, catalog: PortCatalog) -> list[PipelineIssue]:
    """List every problem of a decoded pipeline document.

    Args:
        document: Decoded JSON value sent by the client.
        catalog: Ports of the known blocks, by ``type@version``.

    Returns:
        The shape issues when the document does not read, else its graph issues; empty when valid.
    """
    try:
        parsed = read_document(document)
    except PipelineDocumentError as error:
        return list(error.issues)
    return validate_pipeline(parsed, catalog)


PIPELINE_DOCUMENTS = DocumentKind(
    table=PipelineVersion,
    noun="pipeline",
    not_found=ProjectErrorCode.PIPELINE_VERSION_NOT_FOUND,
    conflict=ProjectErrorCode.PIPELINE_VERSION_CONFLICT,
    invalid=ProjectErrorCode.PIPELINE_INVALID,
    canonicalize=canonical_pipeline,
)
"""Canvas versions: the ``pipeline_versions`` table and the ``pipeline_*`` error codes."""


class PipelineVersionService(VersionedDocumentService):
    """Business rules for canvas versions; every method takes the session of the caller.

    Writes must run on the write session of the single writer; the service never commits.
    """

    def __init__(self, catalog: PortCatalog, clock: Clock = utc_now) -> None:
        """Create the service.

        Args:
            catalog: Ports of the known blocks, by ``type@version`` (the block registry's).
            clock: Source of the current time (replaceable in tests).
        """
        super().__init__(PIPELINE_DOCUMENTS, clock)
        self._catalog = catalog

    def save(
        self,
        session: Session,
        project_id: str,
        document: object,
        note: str | None = None,
        *,
        base_number: BaseNumber = BaseCheck.SKIP,
    ) -> tuple[DocumentVersionView, bool]:
        """Save a valid canvas document as the next version of an active project.

        Args:
            session: Write session.
            project_id: Project identifier.
            document: Decoded pipeline JSON document.
            note: Optional free-text note.
            base_number: Number of the version the draft started from, or ``None`` when it started
                from nothing (the first save). Leave it out to skip the check.

        Returns:
            The version and whether it was created; ``False`` means the document equals the latest
            version, which is returned unchanged.

        Raises:
            ProjectError: With ``PROJECT_NOT_FOUND``, ``PROJECT_ARCHIVED``, ``VALIDATION`` (the note
                is too long), ``PIPELINE_VERSION_CONFLICT`` (the latest version is not
                ``base_number``) or ``PIPELINE_INVALID`` (the document does not read or its graph has
                issues; they are in ``params["issues"]``).
        """
        return self.save_document(
            session, project_id, document, note, base_number=base_number, validate=self.graph_issues
        )

    def graph_issues(self, session: Session, project_id: str, document: object) -> list[dict[str, Any]]:
        """List the graph issues of a document that reads, as the validate endpoint describes them.

        Args:
            session: Write session (unused: the graph checks need no data).
            project_id: Project identifier (unused).
            document: Decoded pipeline JSON document.

        Returns:
            One ``PipelineIssue.to_json`` dict per issue; empty for a valid graph.
        """
        return [issue.to_json() for issue in document_issues(document, self._catalog)]

    def validate(self, session: Session, project_id: str, document: object) -> list[PipelineIssue]:
        """List every problem of a document without saving it; archived projects are accepted.

        Args:
            session: Read session.
            project_id: Project identifier.
            document: Decoded pipeline JSON document (a draft, possibly invalid).

        Returns:
            The issues; a document that does not read gives its shape issues.

        Raises:
            ProjectError: With ``PROJECT_NOT_FOUND``.
        """
        load_project(session, project_id)
        return document_issues(document, self._catalog)
