"""Table of saved workflow versions: immutable documents numbered per project."""

from typing import Any

from sqlalchemy import JSON, CheckConstraint, ForeignKey, Index, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from vision_workflow_builder.storage.base import Base, CreatedAtMixin

CASCADE = "CASCADE"


class WorkflowVersion(CreatedAtMixin, Base):
    """One saved version of a project's workflow; it is never changed after it is written."""

    __tablename__ = "workflow_versions"
    __table_args__ = (
        Index("uq_workflow_versions_project_id_number", "project_id", "number", unique=True),
        CheckConstraint("number >= 1", name="number"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id", ondelete=CASCADE), nullable=False)
    number: Mapped[int] = mapped_column(Integer, nullable=False)
    document: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)
    content_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
