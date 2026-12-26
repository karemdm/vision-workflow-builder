"""Errors of the tasks domain, each with a stable machine-readable code."""

from enum import StrEnum
from typing import Any

from vision_workflow_builder.core.errors import AppError


class TaskErrorCode(StrEnum):
    """Codes that clients use to explain a refused task or job operation."""

    TASK_NOT_FOUND = "task_not_found"
    JOB_NOT_FOUND = "job_not_found"
    ITEM_NOT_FOUND = "item_not_found"
    ITEM_IMAGE_MISSING = "item_image_missing"
    ITEM_IMAGE_UNREADABLE = "item_image_unreadable"
    INVALID_TRANSITION = "job_invalid_transition"
    PREDICTION_NO_OUTPUT = "prediction_no_output"
    RESULT_NOT_FOUND = "result_not_found"
    VALIDATION = "validation_error"


class TaskError(AppError):
    """A task or job operation was refused."""

    def __init__(self, code: TaskErrorCode, detail: str, params: dict[str, Any] | None = None) -> None:
        """Create the error.

        Args:
            code: Stable code that identifies the kind of error.
            detail: Short English explanation.
            params: Values the client can use to build a translated message.
        """
        super().__init__(code.value, params, detail)
