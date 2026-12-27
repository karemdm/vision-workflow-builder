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
    "workflow_version_not_found": 404,
    "pipeline_version_not_found": 404,
    "action_not_found": 404,
    "pipeline_run_not_found": 404,
    "block_run_not_found": 404,
    "task_not_found": 404,
    "job_not_found": 404,
    "item_not_found": 404,
    "item_image_missing": 404,
    "item_image_unreadable": 422,
    "method_not_allowed": 405,
    "conflict": 409,
    "label_conflict": 409,
    "project_name_taken": 409,
    "project_archived": 409,
    "project_not_in_trash": 409,
    "project_purge_pending": 409,
    "activity_running": 409,
    "workflow_version_conflict": 409,
    "workflow_invalid": 422,
    "pipeline_version_conflict": 409,
    "pipeline_invalid": 422,
    "class_name_taken": 409,
    "job_invalid_transition": 409,
    "block_run_invalid_transition": 409,
    "block_run_active": 409,
    "run_output_not_deletable": 409,
    "run_files_busy": 409,
    "input_not_ready": 409,
    "pipeline_run_active": 409,
    "pipeline_run_finished": 409,
    "block_run_finished": 409,
    "import_task_busy": 409,
    "prediction_no_output": 422,
    "predict_no_model": 422,
    "predict_no_class_match": 422,
    "predict_too_many_items": 422,
    "predict_needs_graph": 422,
    "result_not_found": 404,
    "validation_error": 422,
    "invalid_cursor": 400,
    INTERNAL_ERROR: 500,
    "frontend_not_built": 503,
    "service_unavailable": 503,
    "activity_not_found": 404,
    "activity_duplicate_id": 409,
    "activity_invalid_transition": 409,
    "activity_not_waiting": 409,
    "activity_finishing": 409,
    "activity_cross_queue_move": 409,
    "activity_dependency_order": 409,
    "activity_dependency_failed": 409,
    "activity_unknown_dependency": 422,
    "activity_unknown_queue": 422,
    "activity_unknown_kind": 422,
    "activity_invalid_value": 422,
    "worker_protocol_error": 500,
    "worker_launch_failed": 500,
    "model_not_found": 404,
    "model_already_imported": 409,
    "model_in_use": 409,
    "model_invalid": 422,
    "model_task_unsupported": 422,
    "model_output_unsupported": 422,
    "model_classes_missing": 422,
    "model_classes_conflict": 422,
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
