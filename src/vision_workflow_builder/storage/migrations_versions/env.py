"""Alembic environment: runs migrations on the connection handed over by ``storage.migrate``."""

from alembic import context
from sqlalchemy import Connection

from vision_workflow_builder.storage import (
    model_tables,
    pipeline_tables,
    project_tables,
    run_tables,
    tables,
    workflow_tables,
)
from vision_workflow_builder.storage.base import Base

TABLES_MODULES = (tables, project_tables, workflow_tables, model_tables, pipeline_tables, run_tables)


def run_migrations(connection: Connection) -> None:
    """Apply pending revisions on a connection.

    Args:
        connection: Open connection to the workspace database.
    """
    context.configure(connection=connection, target_metadata=Base.metadata, render_as_batch=True)
    with context.begin_transaction():
        context.run_migrations()


run_migrations(context.config.attributes["connection"])
