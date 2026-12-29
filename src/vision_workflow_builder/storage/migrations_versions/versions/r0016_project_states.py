"""Cache the pipeline word and trash size per project, the blob bytes per task, and add list indexes.

Revision ID: 0016
Revises: 0015

Scale audit of 2026-12-29 (issue 355): the Home list computed the pipeline state of each project on every
request, the activity list sorted without an index, the event log had no index, and the storage totals
grouped every item of a project. ``project_states`` holds the cached word (kept by
``orchestration.project_states``) and the size measured when a project was moved to the trash;
``tasks.blob_bytes`` holds the size of the distinct blobs of each task.

Backfill: a project without any canvas version is ``empty``; every other project starts with an unknown
word (``NULL``) that the server computes after start (the computation needs the application code, which a
migration must not import). ``tasks.blob_bytes`` is computed here in SQL. Trash sizes start unknown and
are measured after start too.
"""

import sqlalchemy as sa
from alembic import op

revision = "0016"
down_revision = "0015"
branch_labels = None
depends_on = None

INDEXES: tuple[tuple[str, str, list[str]], ...] = (
    ("ix_projects_deleted_at_id", "projects", ["deleted_at", "id"]),
    ("ix_activity_records_created_at_id", "activity_records", ["created_at", "id"]),
    ("ix_activity_records_project_id_created_at_id", "activity_records", ["project_id", "created_at", "id"]),
    ("ix_activity_records_kind_status_created_at", "activity_records", ["kind", "status", "created_at"]),
    ("ix_events_activity_id", "events", ["activity_id"]),
    ("ix_events_project_id", "events", ["project_id"]),
    ("ix_events_created_at", "events", ["created_at"]),
)
BACKFILL_STATES = """
INSERT INTO project_states (project_id, pipeline_word, running_blocks, trash_bytes)
SELECT p.id,
       CASE WHEN EXISTS (SELECT 1 FROM pipeline_versions v WHERE v.project_id = p.id)
            THEN NULL ELSE 'empty' END,
       0,
       NULL
FROM projects p
"""
BACKFILL_TASK_BYTES = """
UPDATE tasks SET blob_bytes = COALESCE((
    SELECT SUM(size) FROM (
        SELECT MAX(i.size_bytes) AS size FROM items i WHERE i.task_id = tasks.id GROUP BY i.blob_hash
    )
), 0)
"""


def upgrade() -> None:
    """Create ``project_states``, add ``tasks.blob_bytes``, the indexes, and backfill both caches."""
    op.create_table(
        "project_states",
        sa.Column("project_id", sa.String(64), nullable=False),
        sa.Column("pipeline_word", sa.String(32), nullable=True),
        sa.Column("running_blocks", sa.Integer(), nullable=False),
        sa.Column("trash_bytes", sa.BigInteger(), nullable=True),
        sa.PrimaryKeyConstraint("project_id", name="pk_project_states"),
        sa.CheckConstraint("running_blocks >= 0", name="ck_project_states_running_blocks"),
        sa.ForeignKeyConstraint(
            ["project_id"], ["projects.id"], name="fk_project_states_project_id_projects", ondelete="CASCADE"
        ),
    )
    op.create_index("ix_project_states_pipeline_word", "project_states", ["pipeline_word"])
    op.add_column("tasks", sa.Column("blob_bytes", sa.BigInteger(), nullable=False, server_default="0"))
    for name, table, columns in INDEXES:
        op.create_index(name, table, columns)
    op.execute(BACKFILL_STATES)
    op.execute(BACKFILL_TASK_BYTES)


def downgrade() -> None:
    """Drop the indexes, ``tasks.blob_bytes`` and ``project_states``; no other data changes."""
    for name, table, _ in reversed(INDEXES):
        op.drop_index(name, table_name=table)
    op.drop_column("tasks", "blob_bytes")
    op.drop_index("ix_project_states_pipeline_word", table_name="project_states")
    op.drop_table("project_states")
