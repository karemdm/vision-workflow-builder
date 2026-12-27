"""Tables of pipeline runs, block runs, their resolved inputs and their files.

Columns follow docs/design/13-slice1-contracts.md §2.4. The value lists below mirror the enums of
``pipeline/run_states.py`` and ``orchestration/run_files.py`` (storage may not import them); a test
keeps both sides equal. ``activity_id`` has no foreign key: activities are not project-owned rows.
"""

from datetime import datetime
from typing import Any

from sqlalchemy import JSON, Boolean, CheckConstraint, ForeignKey, Index, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from vision_workflow_builder.storage.base import Base, CreatedAtMixin, UtcDateTime
from vision_workflow_builder.storage.project_tables import one_of

CASCADE = "CASCADE"
SET_NULL = "SET NULL"

RUN_SCOPES = ("block", "from", "all", "selected")
PIPELINE_RUN_STATES = ("running", "done", "partly_failed", "failed", "cancelled")
BLOCK_RUN_KINDS = ("block", "action")
BLOCK_RUN_STATES = (
    "queued",
    "waiting_deps",
    "running",
    "waiting_user",
    "done",
    "failed",
    "cancelled",
    "output_removed",
)
ARTIFACT_ROLES = ("input", "output", "tmp")
ARTIFACT_LOCATIONS = ("run", "activity")


class PipelineRun(CreatedAtMixin, Base):
    """One Run pipeline, Run from here or Run block request and the plan it was made from."""

    __tablename__ = "pipeline_runs"
    __table_args__ = (
        Index("ix_pipeline_runs_project_id_created_at_id", "project_id", "created_at", "id"),
        CheckConstraint(one_of("scope", RUN_SCOPES), name="scope"),
        CheckConstraint(one_of("state", PIPELINE_RUN_STATES), name="state"),
        CheckConstraint("version_number >= 1", name="version_number"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id", ondelete=CASCADE), nullable=False)
    version_number: Mapped[int] = mapped_column(Integer, nullable=False)
    scope: Mapped[str] = mapped_column(String(16), nullable=False)
    root_block_id: Mapped[str | None] = mapped_column(String(200), nullable=True)
    plan: Mapped[list[dict[str, Any]]] = mapped_column(JSON, nullable=False, default=list)
    state: Mapped[str] = mapped_column(String(16), nullable=False)
    finished_at: Mapped[datetime | None] = mapped_column(UtcDateTime(), nullable=True)
    stop_requested_at: Mapped[datetime | None] = mapped_column(UtcDateTime(), nullable=True)
    """Set by Stop in the write that cancels (13 §4, migration 0014); the run then ends ``cancelled``."""


class BlockRun(CreatedAtMixin, Base):
    """One execution of a canvas block, or one action row (``kind = action``, 10 §2.12)."""

    __tablename__ = "block_runs"
    __table_args__ = (
        Index(
            "ix_block_runs_project_id_block_id_created_at_id", "project_id", "block_id", "created_at", "id"
        ),
        Index("ix_block_runs_activity_id", "activity_id"),
        Index("ix_block_runs_project_id_state", "project_id", "state"),
        Index("ix_block_runs_pipeline_run_id", "pipeline_run_id"),
        CheckConstraint(one_of("kind", BLOCK_RUN_KINDS), name="kind"),
        CheckConstraint(one_of("state", BLOCK_RUN_STATES), name="state"),
        CheckConstraint(
            "(kind = 'block' AND block_id IS NOT NULL AND action IS NULL)"
            " OR (kind = 'action' AND action IS NOT NULL)",
            name="kind_fields",
        ),
        CheckConstraint("block_version >= 1", name="block_version"),
        CheckConstraint("bytes_input >= 0 AND bytes_output >= 0 AND bytes_tmp >= 0", name="bytes"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id", ondelete=CASCADE), nullable=False)
    pipeline_run_id: Mapped[str | None] = mapped_column(
        ForeignKey("pipeline_runs.id", ondelete=SET_NULL), nullable=True
    )
    kind: Mapped[str] = mapped_column(String(16), nullable=False)
    block_id: Mapped[str | None] = mapped_column(String(200), nullable=True)
    block_type: Mapped[str] = mapped_column(String(100), nullable=False)
    block_version: Mapped[int] = mapped_column(Integer, nullable=False)
    action: Mapped[str | None] = mapped_column(String(100), nullable=True)
    state: Mapped[str] = mapped_column(String(16), nullable=False)
    adopted: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    activity_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    params_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    fingerprint: Mapped[str | None] = mapped_column(String(64), nullable=True)
    fingerprint_parts: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    outputs: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    error: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    bytes_input: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    bytes_output: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    bytes_tmp: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    started_at: Mapped[datetime | None] = mapped_column(UtcDateTime(), nullable=True)
    finished_at: Mapped[datetime | None] = mapped_column(UtcDateTime(), nullable=True)


class BlockRunInput(Base):
    """One resolved input of a block run: the upstream run linked to a port and its fingerprint.

    The upstream link is set to null when that run row goes, so lineage keeps the fingerprint; a
    surrogate key holds the row then, and ``(block_run_id, port, upstream_block_run_id)`` stays unique.
    """

    __tablename__ = "block_run_inputs"
    __table_args__ = (
        Index(
            "uq_block_run_inputs_block_run_id_port_upstream",
            "block_run_id",
            "port",
            "upstream_block_run_id",
            unique=True,
        ),
        Index("ix_block_run_inputs_upstream_block_run_id", "upstream_block_run_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    block_run_id: Mapped[str] = mapped_column(ForeignKey("block_runs.id", ondelete=CASCADE), nullable=False)
    port: Mapped[str] = mapped_column(String(100), nullable=False)
    upstream_block_run_id: Mapped[str | None] = mapped_column(
        ForeignKey("block_runs.id", ondelete=SET_NULL), nullable=True
    )
    upstream_fingerprint: Mapped[str | None] = mapped_column(String(64), nullable=True)


class Artifact(CreatedAtMixin, Base):
    """A file or folder of a block run, under its run folder or inside an activity folder."""

    __tablename__ = "artifacts"
    __table_args__ = (
        Index("uq_artifacts_block_run_id_path", "block_run_id", "path", unique=True),
        CheckConstraint(one_of("role", ARTIFACT_ROLES), name="role"),
        CheckConstraint(one_of("location", ARTIFACT_LOCATIONS), name="location"),
        CheckConstraint("bytes >= 0", name="bytes"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    block_run_id: Mapped[str] = mapped_column(ForeignKey("block_runs.id", ondelete=CASCADE), nullable=False)
    role: Mapped[str] = mapped_column(String(16), nullable=False)
    location: Mapped[str] = mapped_column(String(16), nullable=False)
    path: Mapped[str] = mapped_column(Text, nullable=False)
    bytes: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
