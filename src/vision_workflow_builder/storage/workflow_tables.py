"""Table of saved workflow versions: immutable documents numbered per project."""

from vision_workflow_builder.storage.base import Base
from vision_workflow_builder.storage.versioned_tables import VersionedDocumentMixin


class WorkflowVersion(VersionedDocumentMixin, Base):
    """One saved version of a project's workflow (item graph); it is never changed after it is written."""

    __tablename__ = "workflow_versions"
