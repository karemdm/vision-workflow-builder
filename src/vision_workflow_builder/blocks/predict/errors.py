"""Refusals of the Predict block, each with a stable code (13-slice1-contracts §5.2, §7.2)."""

from enum import StrEnum
from typing import Any

from vision_workflow_builder.core.errors import AppError


class PredictErrorCode(StrEnum):
    """Codes a Predict run is refused with; the UI translates them under ``canvas.runErrors``."""

    NO_MODEL = "predict_no_model"
    NO_CLASS_MATCH = "predict_no_class_match"
    TOO_MANY_ITEMS = "predict_too_many_items"
    NEEDS_GRAPH = "predict_needs_graph"


class PredictError(AppError):
    """A Predict run was refused before its activity was submitted."""

    def __init__(self, code: PredictErrorCode, detail: str, params: dict[str, Any] | None = None) -> None:
        """Create the error.

        Args:
            code: Stable code that identifies the refusal.
            detail: Short English explanation.
            params: Values the client can use to build a translated message.
        """
        super().__init__(code.value, params, detail)
