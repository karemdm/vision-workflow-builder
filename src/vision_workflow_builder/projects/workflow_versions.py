"""Save and read the versions of a project's workflow.

A version is the workflow document in its canonical form (current schema, migrated on save) with its
content hash. Versions are numbered 1, 2, 3... per project and never change. Saving a document whose
hash equals the latest version's returns that version instead of adding a duplicate. A save can name
the version its draft started from (``base_number``) and is refused when a newer one exists, and can be
checked against the block registry so that only valid graphs are stored. The checks and the insert run
in one write transaction, so two saves from the same base cannot both win.
"""

from enum import Enum
from typing import Literal

from sqlalchemy import func, select
from sqlalchemy.orm import Session, defer

from vision_workflow_builder.projects.errors import ProjectError, ProjectErrorCode
from vision_workflow_builder.projects.models import MAX_NOTE_LENGTH, Clock, WorkflowVersionView
from vision_workflow_builder.projects.service import load_active_project, load_project, map_page
from vision_workflow_builder.projects.workflow_validation import WorkflowValidationService
from vision_workflow_builder.storage.base import utc_now
from vision_workflow_builder.storage.ids import new_id
from vision_workflow_builder.storage.pagination import DEFAULT_LIMIT, Page, paginate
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

SORT_KEYS = {"number": WorkflowVersion.number, "created_at": WorkflowVersion.created_at}


class BaseCheck(Enum):
    """Marker for a save that does not check which version its draft started from."""

    SKIP = "skip"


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


def to_view(row: WorkflowVersion, *, with_document: bool) -> WorkflowVersionView:
    """Build the view of a version row.

    Args:
        row: Version row.
        with_document: Whether to include the document (list summaries leave it out).

    Returns:
        The immutable view.
    """
    return WorkflowVersionView(
        id=row.id,
        project_id=row.project_id,
        number=row.number,
        content_hash=row.content_hash,
        note=row.note,
        created_at=row.created_at,
        document=row.document if with_document else None,
    )


def to_summary(row: WorkflowVersion) -> WorkflowVersionView:
    """Build the view of a version row without its document.

    Args:
        row: Version row.

    Returns:
        The immutable view with ``document`` set to ``None``.
    """
    return to_view(row, with_document=False)


def not_found(project_id: str, number: int | None) -> ProjectError:
    """Build the error for a missing version.

    Args:
        project_id: Project identifier.
        number: Requested version number, or ``None`` when the project has no version at all.

    Returns:
        The error to raise.
    """
    what = "has no workflow version" if number is None else f"has no workflow version {number}"
    return ProjectError(
        ProjectErrorCode.WORKFLOW_VERSION_NOT_FOUND,
        f"project {project_id} {what}",
        {"project_id": project_id, "number": number},
    )


class WorkflowVersionService:
    """Business rules for workflow versions; every method takes the session of the caller.

    Writes must run on the write session of the single writer; the service never commits.
    """

    def __init__(self, clock: Clock = utc_now) -> None:
        """Create the service.

        Args:
            clock: Source of the current time (replaceable in tests).
        """
        self._clock = clock
        self._validation = WorkflowValidationService()

    def save(
        self,
        session: Session,
        project_id: str,
        document: object,
        note: str | None = None,
        *,
        base_number: int | Literal[BaseCheck.SKIP] | None = BaseCheck.SKIP,
        registry: BlockRegistry | None = None,
    ) -> tuple[WorkflowVersionView, bool]:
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
        load_active_project(session, project_id)
        clean_note = self._clean_note(note)
        workflow = self._parse(document)
        digest = workflow_hash(workflow)
        latest = self._latest_row(session, project_id)
        if latest is not None and latest.content_hash == digest:
            return to_view(latest, with_document=True), False
        latest_number = None if latest is None else latest.number
        if base_number is not BaseCheck.SKIP and base_number != latest_number:
            raise ProjectError(
                ProjectErrorCode.WORKFLOW_VERSION_CONFLICT,
                f"version {latest_number} was saved after version {base_number}",
                {"project_id": project_id, "base_number": base_number, "latest_number": latest_number},
            )
        if registry is not None:
            issues = self._validation.validate(session, project_id, document, registry)
            if issues:
                raise ProjectError(
                    ProjectErrorCode.WORKFLOW_INVALID,
                    f"the workflow has {len(issues)} issue(s) and cannot be saved",
                    {"issues": [issue_params(issue) for issue in issues]},
                )
        row = WorkflowVersion(
            id=new_id(),
            project_id=project_id,
            number=1 if latest_number is None else latest_number + 1,
            document=workflow_to_document(workflow),
            content_hash=digest,
            note=clean_note,
            created_at=self._clock(),
        )
        session.add(row)
        session.flush()
        return to_view(row, with_document=True), True

    def get(self, session: Session, project_id: str, number: int) -> WorkflowVersionView:
        """Read one version with its document.

        Args:
            session: Read session.
            project_id: Project identifier.
            number: Version number.

        Returns:
            The version.

        Raises:
            ProjectError: With ``PROJECT_NOT_FOUND`` or ``WORKFLOW_VERSION_NOT_FOUND``.
        """
        load_project(session, project_id)
        row = session.scalars(
            select(WorkflowVersion).where(
                WorkflowVersion.project_id == project_id, WorkflowVersion.number == number
            )
        ).first()
        if row is None:
            raise not_found(project_id, number)
        return to_view(row, with_document=True)

    def latest(self, session: Session, project_id: str) -> WorkflowVersionView:
        """Read the newest version with its document.

        Args:
            session: Read session.
            project_id: Project identifier.

        Returns:
            The version with the highest number.

        Raises:
            ProjectError: With ``PROJECT_NOT_FOUND`` or ``WORKFLOW_VERSION_NOT_FOUND`` (none saved yet).
        """
        load_project(session, project_id)
        row = self._latest_row(session, project_id)
        if row is None:
            raise not_found(project_id, None)
        return to_view(row, with_document=True)

    def list_versions(
        self,
        session: Session,
        project_id: str,
        *,
        sort: str = "number",
        descending: bool = True,
        limit: int = DEFAULT_LIMIT,
        cursor: str | None = None,
    ) -> Page:
        """List the versions of a project without their documents, newest first by default.

        Args:
            session: Read session.
            project_id: Project identifier.
            sort: ``number`` or ``created_at``.
            descending: Whether to sort in descending order.
            limit: Page size.
            cursor: Cursor of the previous page.

        Returns:
            A page of ``WorkflowVersionView`` items whose ``document`` is ``None``.

        Raises:
            ProjectError: With ``PROJECT_NOT_FOUND``.
        """
        load_project(session, project_id)
        query = (
            select(WorkflowVersion)
            .where(WorkflowVersion.project_id == project_id)
            .options(defer(WorkflowVersion.document))
        )
        page = paginate(
            session,
            query,
            id_column=WorkflowVersion.id,
            sortable=SORT_KEYS,
            sort=sort,
            descending=descending,
            limit=limit,
            cursor=cursor,
        )
        return map_page(page, to_summary)

    @staticmethod
    def _latest_row(session: Session, project_id: str) -> WorkflowVersion | None:
        """Find the version with the highest number.

        Args:
            session: Database session.
            project_id: Project identifier.

        Returns:
            The row, or ``None`` when the project has no version.
        """
        number = select(func.max(WorkflowVersion.number)).where(WorkflowVersion.project_id == project_id)
        return session.scalars(
            select(WorkflowVersion).where(
                WorkflowVersion.project_id == project_id, WorkflowVersion.number == number.scalar_subquery()
            )
        ).first()

    @staticmethod
    def _clean_note(note: str | None) -> str | None:
        """Trim a note and check its length.

        Args:
            note: Note typed by the user, if any.

        Returns:
            The trimmed note, or ``None`` when absent or blank.

        Raises:
            ProjectError: With ``VALIDATION`` when the note is too long.
        """
        clean = (note or "").strip()
        if len(clean) > MAX_NOTE_LENGTH:
            raise ProjectError(
                ProjectErrorCode.VALIDATION,
                f"the note is longer than {MAX_NOTE_LENGTH} characters",
                {"field": "note", "max": MAX_NOTE_LENGTH},
            )
        return clean or None

    @staticmethod
    def _parse(document: object) -> Workflow:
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
