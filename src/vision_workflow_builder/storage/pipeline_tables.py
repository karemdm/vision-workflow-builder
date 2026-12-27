"""Table of saved canvas versions: immutable pipeline documents numbered per project.

One canvas per project, so the project row is the pipeline's identity and no ``pipelines`` table
exists (docs/design/13-slice1-contracts.md §2.2).
"""

from vision_workflow_builder.storage.base import Base
from vision_workflow_builder.storage.versioned_tables import VersionedDocumentMixin


class PipelineVersion(VersionedDocumentMixin, Base):
    """One saved version of a project's canvas; it is never changed after it is written."""

    __tablename__ = "pipeline_versions"
