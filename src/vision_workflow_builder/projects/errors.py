"""Errors of the projects domain, each with a stable machine-readable code."""

from enum import StrEnum
from typing import Any

from vision_workflow_builder.core.errors import AppError


class ProjectErrorCode(StrEnum):
    """Codes that clients use to explain a refused project operation."""

    PROJECT_NOT_FOUND = "project_not_found"
    PROJECT_NAME_TAKEN = "project_name_taken"
    PROJECT_ARCHIVED = "project_archived"
    PROJECT_NOT_IN_TRASH = "project_not_in_trash"
    PROJECT_PURGE_PENDING = "project_purge_pending"
    ACTIVITY_RUNNING = "activity_running"
    CLASS_NOT_FOUND = "class_not_found"
    CLASS_NAME_TAKEN = "class_name_taken"
    WORKFLOW_VERSION_NOT_FOUND = "workflow_version_not_found"
    WORKFLOW_VERSION_CONFLICT = "workflow_version_conflict"
    WORKFLOW_INVALID = "workflow_invalid"
    PIPELINE_VERSION_NOT_FOUND = "pipeline_version_not_found"
    PIPELINE_VERSION_CONFLICT = "pipeline_version_conflict"
    PIPELINE_INVALID = "pipeline_invalid"
    VALIDATION = "validation_error"


class ProjectError(AppError):
    """A project operation was refused."""

    def __init__(self, code: ProjectErrorCode, detail: str, params: dict[str, Any] | None = None) -> None:
        """Create the error.

        Args:
            code: Stable code that identifies the kind of error.
            detail: Short English explanation.
            params: Values the client can use to build a translated message.
        """
        super().__init__(code.value, params, detail)
