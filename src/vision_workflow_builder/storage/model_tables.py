"""Table of imported models: one row per model file, whose content hash is its version."""

from sqlalchemy import JSON, BigInteger, CheckConstraint, Index, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from vision_workflow_builder.core.model_heads import HEAD_RAW, MODEL_HEADS
from vision_workflow_builder.storage.base import Base, CreatedAtMixin
from vision_workflow_builder.storage.project_tables import one_of

MODEL_TASKS = ("detection",)
MODEL_FORMATS = ("onnx",)


class ModelRecord(CreatedAtMixin, Base):
    """An imported model; the file is the blob named by ``version`` and never changes."""

    __tablename__ = "models"
    __table_args__ = (
        Index("uq_models_version", "version", unique=True),
        Index("ix_models_name_id", "name", "id"),
        Index("ix_models_created_at_id", "created_at", "id"),
        CheckConstraint(one_of("task", MODEL_TASKS), name="task"),
        CheckConstraint(one_of("format", MODEL_FORMATS), name="format"),
        CheckConstraint(one_of("head", MODEL_HEADS), name="head"),
        CheckConstraint("input_width > 0 AND input_height > 0", name="input_size"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    version: Mapped[str] = mapped_column(String(64), nullable=False)
    task: Mapped[str] = mapped_column(String(32), nullable=False)
    format: Mapped[str] = mapped_column(String(16), nullable=False)
    input_width: Mapped[int] = mapped_column(Integer, nullable=False)
    input_height: Mapped[int] = mapped_column(Integer, nullable=False)
    head: Mapped[str] = mapped_column(String(16), nullable=False, server_default=HEAD_RAW)
    class_names: Mapped[list[str]] = mapped_column(JSON, nullable=False)
    size_bytes: Mapped[int] = mapped_column(BigInteger, nullable=False)
