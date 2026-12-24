"""Errors raised by the activities layer, each with a stable machine-readable code."""

from enum import StrEnum


class ActivityErrorCode(StrEnum):
    """Stable codes the API and the UI use to explain a refused activity operation."""

    NOT_FOUND = "activity_not_found"
    DUPLICATE_ID = "activity_duplicate_id"
    INVALID_TRANSITION = "activity_invalid_transition"
    NOT_WAITING = "activity_not_waiting"
    FINISHING = "activity_finishing"
    CROSS_QUEUE_MOVE = "activity_cross_queue_move"
    DEPENDENCY_ORDER = "activity_dependency_order"
    UNKNOWN_DEPENDENCY = "activity_unknown_dependency"
    DEPENDENCY_FAILED = "activity_dependency_failed"
    UNKNOWN_QUEUE = "activity_unknown_queue"
    UNKNOWN_KIND = "activity_unknown_kind"
    INVALID_VALUE = "activity_invalid_value"
    PROTOCOL = "worker_protocol_error"
    LAUNCH_FAILED = "worker_launch_failed"


class ActivityError(Exception):
    """An activity operation was refused or failed.

    Attributes:
        code: Stable code that identifies the kind of error.
        message: Human-readable explanation in plain English.
    """

    def __init__(self, code: ActivityErrorCode, message: str) -> None:
        """Create the error.

        Args:
            code: Stable code that identifies the kind of error.
            message: Human-readable explanation in plain English.
        """
        super().__init__(f"{code}: {message}")
        self.code = code
        self.message = message


class ProtocolError(ActivityError):
    """A worker wrote a line that does not follow the worker protocol."""

    def __init__(self, message: str) -> None:
        """Create the error.

        Args:
            message: What is wrong with the line.
        """
        super().__init__(ActivityErrorCode.PROTOCOL, message)
