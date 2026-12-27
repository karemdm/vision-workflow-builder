"""Columns shared by the tables of versioned documents (docs/design/13-slice1-contracts.md §2.3, §9).

A versioned document is saved as immutable rows numbered 1, 2, 3... per project, each holding the
canonical document and its SHA-256 content hash. ``workflow_versions`` and ``pipeline_versions`` are
two tables with these same columns, a unique ``(project_id, number)`` index and ``number >= 1``.
"""

from typing import Any

from sqlalchemy import JSON, CheckConstraint, ForeignKey, Index, Integer, String, Text
from sqlalchemy.orm import Mapped, declared_attr, mapped_column

from vision_workflow_builder.storage.base import CreatedAtMixin

CASCADE = "CASCADE"


class VersionedDocumentMixin(CreatedAtMixin):
    """One saved version of a project's document; it is never changed after it is written."""

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id", ondelete=CASCADE), nullable=False)
    number: Mapped[int] = mapped_column(Integer, nullable=False)
    document: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)
    content_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)

    @declared_attr.directive
    @classmethod
    def __table_args__(cls) -> tuple[Any, ...]:
        """Declare the unique number per project and the positive number check of each table.

        Returns:
            The index ``uq_<table>_project_id_number`` and the check ``ck_<table>_number``.
        """
        table = cls.__tablename__  # type: ignore[attr-defined]
        return (
            Index(f"uq_{table}_project_id_number", "project_id", "number", unique=True),
            CheckConstraint("number >= 1", name="number"),
        )
