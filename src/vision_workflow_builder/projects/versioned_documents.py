"""Save and read the numbered versions of a project document (docs/design/13-slice1-contracts.md §9).

A version is a document in its canonical form with its content hash. Versions are numbered 1, 2, 3...
per project and never change. Saving a document whose hash equals the latest version's returns that
version instead of adding a duplicate. A save can name the version its draft started from
(``base_number``) and is refused when a newer one exists, and can be checked by a validator so that
only valid documents are stored. The checks and the insert run in one write transaction, so two saves
from the same base cannot both win.

The workflow (item graph) and the pipeline (canvas) versions are two configurations of this service:
each gives its table, its noun, its three error codes and how its documents are read and hashed.
"""

from collections.abc import Callable
from dataclasses import dataclass
from enum import Enum
from typing import Any, Literal

from sqlalchemy import func, select
from sqlalchemy.orm import Session, defer

from vision_workflow_builder.projects.errors import ProjectError, ProjectErrorCode
from vision_workflow_builder.projects.models import MAX_NOTE_LENGTH, Clock, DocumentVersionView
from vision_workflow_builder.projects.service import load_active_project, load_project, map_page
from vision_workflow_builder.storage.base import utc_now
from vision_workflow_builder.storage.ids import new_id
from vision_workflow_builder.storage.pagination import DEFAULT_LIMIT, Page, paginate
from vision_workflow_builder.storage.versioned_tables import VersionedDocumentMixin

Canonicalizer = Callable[[object], tuple[dict[str, Any], str]]
"""Reads a decoded document and returns its canonical form and content hash, or raises ``ProjectError``."""
Validator = Callable[[Session, str, object], list[dict[str, Any]]]
"""Lists the issues of a document for a project, as the API describes them; empty when it is valid."""


class BaseCheck(Enum):
    """Marker for a save that does not check which version its draft started from."""

    SKIP = "skip"


BaseNumber = int | Literal[BaseCheck.SKIP] | None
"""The version a draft started from, ``None`` for the first save, or ``BaseCheck.SKIP``."""


@dataclass(frozen=True)
class DocumentKind:
    """What makes one kind of versioned document.

    Attributes:
        table: Mapped table of the versions (a ``VersionedDocumentMixin`` subclass).
        noun: Word used in messages (``workflow``, ``pipeline``).
        not_found: Code of a missing version.
        conflict: Code of a save whose base is not the latest version.
        invalid: Code of a save refused by the validator.
        canonicalize: Reads a document into its canonical form and content hash.
    """

    table: type[VersionedDocumentMixin]
    noun: str
    not_found: ProjectErrorCode
    conflict: ProjectErrorCode
    invalid: ProjectErrorCode
    canonicalize: Canonicalizer


def to_view(row: VersionedDocumentMixin, *, with_document: bool) -> DocumentVersionView:
    """Build the view of a version row.

    Args:
        row: Version row.
        with_document: Whether to include the document (list summaries leave it out).

    Returns:
        The immutable view.
    """
    return DocumentVersionView(
        id=row.id,
        project_id=row.project_id,
        number=row.number,
        content_hash=row.content_hash,
        note=row.note,
        created_at=row.created_at,
        document=row.document if with_document else None,
    )


def to_summary(row: VersionedDocumentMixin) -> DocumentVersionView:
    """Build the view of a version row without its document.

    Args:
        row: Version row.

    Returns:
        The immutable view with ``document`` set to ``None``.
    """
    return to_view(row, with_document=False)


def clean_note(note: str | None) -> str | None:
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


class VersionedDocumentService:
    """Business rules for the versions of one kind of document; every method takes the caller's session.

    Writes must run on the write session of the single writer; the service never commits.
    """

    def __init__(self, kind: DocumentKind, clock: Clock = utc_now) -> None:
        """Create the service.

        Args:
            kind: The kind of document.
            clock: Source of the current time (replaceable in tests).
        """
        self._kind = kind
        self._clock = clock

    def save_document(
        self,
        session: Session,
        project_id: str,
        document: object,
        note: str | None = None,
        *,
        base_number: BaseNumber = BaseCheck.SKIP,
        validate: Validator | None = None,
    ) -> tuple[DocumentVersionView, bool]:
        """Save a document as the next version of an active project.

        Args:
            session: Write session.
            project_id: Project identifier.
            document: Decoded JSON document.
            note: Optional free-text note.
            base_number: Number of the version the draft started from, or ``None`` when it started
                from nothing (the first save). Leave it out to skip the check.
            validate: Lists the document's issues; leave it out to store any document that reads.

        Returns:
            The version and whether it was created; ``False`` means the document equals the latest
            version, which is returned unchanged (its note is kept) whatever ``base_number`` is.

        Raises:
            ProjectError: With ``PROJECT_NOT_FOUND``, ``PROJECT_ARCHIVED``, ``VALIDATION`` (the note
                is too long), the kind's read error, its conflict code (the latest version is not
                ``base_number``) or its invalid code (the issues are in ``params["issues"]``).
        """
        load_active_project(session, project_id)
        note_text = clean_note(note)
        canonical, digest = self._kind.canonicalize(document)
        latest = self._latest_row(session, project_id)
        if latest is not None and latest.content_hash == digest:
            return to_view(latest, with_document=True), False
        latest_number = None if latest is None else latest.number
        if base_number is not BaseCheck.SKIP and base_number != latest_number:
            raise ProjectError(
                self._kind.conflict,
                f"version {latest_number} was saved after version {base_number}",
                {"project_id": project_id, "base_number": base_number, "latest_number": latest_number},
            )
        issues = [] if validate is None else validate(session, project_id, document)
        if issues:
            raise ProjectError(
                self._kind.invalid,
                f"the {self._kind.noun} has {len(issues)} issue(s) and cannot be saved",
                {"issues": issues},
            )
        # The table is a mapped subclass of the mixin, whose declarative constructor takes the columns.
        row = self._kind.table(  # type: ignore[call-arg]
            id=new_id(),
            project_id=project_id,
            number=1 if latest_number is None else latest_number + 1,
            document=canonical,
            content_hash=digest,
            note=note_text,
            created_at=self._clock(),
        )
        session.add(row)
        session.flush()
        return to_view(row, with_document=True), True

    def get(self, session: Session, project_id: str, number: int) -> DocumentVersionView:
        """Read one version with its document.

        Args:
            session: Read session.
            project_id: Project identifier.
            number: Version number.

        Returns:
            The version.

        Raises:
            ProjectError: With ``PROJECT_NOT_FOUND`` or the kind's not-found code.
        """
        load_project(session, project_id)
        table = self._kind.table
        row = session.scalars(
            select(table).where(table.project_id == project_id, table.number == number)
        ).first()
        if row is None:
            raise self._not_found(project_id, number)
        return to_view(row, with_document=True)

    def latest(self, session: Session, project_id: str) -> DocumentVersionView:
        """Read the newest version with its document.

        Args:
            session: Read session.
            project_id: Project identifier.

        Returns:
            The version with the highest number.

        Raises:
            ProjectError: With ``PROJECT_NOT_FOUND`` or the kind's not-found code (none saved yet).
        """
        load_project(session, project_id)
        row = self._latest_row(session, project_id)
        if row is None:
            raise self._not_found(project_id, None)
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
            A page of ``DocumentVersionView`` items whose ``document`` is ``None``.

        Raises:
            ProjectError: With ``PROJECT_NOT_FOUND``.
        """
        load_project(session, project_id)
        table = self._kind.table
        query = select(table).where(table.project_id == project_id).options(defer(table.document))
        page = paginate(
            session,
            query,
            id_column=table.id,
            sortable={"number": table.number, "created_at": table.created_at},
            sort=sort,
            descending=descending,
            limit=limit,
            cursor=cursor,
        )
        return map_page(page, to_summary)

    def _latest_row(self, session: Session, project_id: str) -> VersionedDocumentMixin | None:
        """Find the version with the highest number.

        Args:
            session: Database session.
            project_id: Project identifier.

        Returns:
            The row, or ``None`` when the project has no version.
        """
        table = self._kind.table
        number = select(func.max(table.number)).where(table.project_id == project_id)
        return session.scalars(
            select(table).where(table.project_id == project_id, table.number == number.scalar_subquery())
        ).first()

    def _not_found(self, project_id: str, number: int | None) -> ProjectError:
        """Build the error for a missing version.

        Args:
            project_id: Project identifier.
            number: Requested version number, or ``None`` when the project has no version at all.

        Returns:
            The error to raise.
        """
        noun = self._kind.noun
        what = f"has no {noun} version" if number is None else f"has no {noun} version {number}"
        return ProjectError(
            self._kind.not_found, f"project {project_id} {what}", {"project_id": project_id, "number": number}
        )
