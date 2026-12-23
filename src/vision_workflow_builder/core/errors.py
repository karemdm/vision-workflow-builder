"""Application errors and the single table that maps error codes to HTTP statuses."""

from typing import Any

INTERNAL_ERROR = "internal_error"
DEFAULT_STATUS = 500

ERROR_STATUS: dict[str, int] = {
    "bad_request": 400,
    "path_unsafe": 400,
    "unauthorized": 401,
    "host_not_allowed": 403,
    "origin_not_allowed": 403,
    "not_found": 404,
    "project_not_found": 404,
    "class_not_found": 404,
    "task_not_found": 404,
    "job_not_found": 404,
    "method_not_allowed": 405,
    "conflict": 409,
    "label_conflict": 409,
    "project_name_taken": 409,
    "project_archived": 409,
    "class_name_taken": 409,
    "job_invalid_transition": 409,
    "validation_error": 422,
    INTERNAL_ERROR: 500,
    "frontend_not_built": 503,
}


class AppError(Exception):
    """Error with a stable machine-readable code, shown to clients as ``{code, detail, params}``.

    Attributes:
        code: Stable error code; the HTTP status comes from ``ERROR_STATUS``.
        params: Values the client can use to build a translated message.
        detail: Short English description for logs and developers.
    """

    def __init__(self, code: str, params: dict[str, Any] | None = None, detail: str | None = None) -> None:
        """Create the error.

        Args:
            code: Stable error code.
            params: Values for the translated message.
            detail: English description; defaults to the code.
        """
        super().__init__(detail or code)
        self.code = code
        self.params: dict[str, Any] = dict(params or {})
        self.detail = detail or code


def status_for(code: str) -> int:
    """Return the HTTP status of an error code.

    Args:
        code: Error code.

    Returns:
        The mapped status; unknown codes map to 500.
    """
    return ERROR_STATUS.get(code, DEFAULT_STATUS)
