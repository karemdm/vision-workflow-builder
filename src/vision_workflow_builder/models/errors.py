"""Errors of the models domain, each with a stable machine-readable code."""

from enum import StrEnum
from typing import Any

from vision_workflow_builder.core.errors import AppError


class ModelErrorCode(StrEnum):
    """Codes that clients use to explain a refused model operation."""

    MODEL_NOT_FOUND = "model_not_found"
    MODEL_ALREADY_IMPORTED = "model_already_imported"
    MODEL_IN_USE = "model_in_use"
    MODEL_INVALID = "model_invalid"
    MODEL_TASK_UNSUPPORTED = "model_task_unsupported"
    MODEL_OUTPUT_UNSUPPORTED = "model_output_unsupported"
    MODEL_CLASSES_MISSING = "model_classes_missing"
    MODEL_CLASSES_CONFLICT = "model_classes_conflict"
    VALIDATION = "validation_error"


class ModelError(AppError):
    """A model operation was refused."""

    def __init__(self, code: ModelErrorCode, detail: str, params: dict[str, Any] | None = None) -> None:
        """Create the error.

        Args:
            code: Stable code that identifies the kind of error.
            detail: Short English explanation.
            params: Values the client can use to build a translated message.
        """
        super().__init__(code.value, params, detail)
