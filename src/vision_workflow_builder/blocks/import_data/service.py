"""Server side of the Import block: today's ``data.import`` activity, launched and collected for a block run.

A run reads the node parameters from its ``input/input.json`` (``params``), turns them into today's
``ImportSpec`` and submits the ``data.import`` activity through ``tasks/importing.py``, so the path rules,
limits and folder-name default stay those of the Data import (docs/design/13-slice1-contracts.md §5.1).
The activity's finaliser creates the task; ``collect`` maps the task to the run's ``task_ids`` output.
Importing into an existing task is B6b and is refused here with ``import_target_unsupported``.
"""

from collections.abc import Mapping, Sequence
from dataclasses import replace
from pathlib import Path
from typing import Any

from pydantic import ValidationError

from vision_workflow_builder.activities.kinds import DATA_IMPORT_KIND
from vision_workflow_builder.activities.models import ActivityPriority
from vision_workflow_builder.activities.runner import ActivityRunner
from vision_workflow_builder.blocks.import_data.params import (
    EveryNthSampling,
    ExistingTaskTarget,
    ImportParams,
)
from vision_workflow_builder.core.errors import AppError
from vision_workflow_builder.pipeline.launch import BlockOutcome, LaunchRequest
from vision_workflow_builder.tasks.errors import TaskError, TaskErrorCode
from vision_workflow_builder.tasks.importing import ImportSpec, import_params

TASK_IDS_OUTPUT = "task_ids"
"""Key of the run's ``outputs`` that lists the tasks the run created."""
IMPORT_NO_SOURCE = "import_no_source"
"""Refusal: the block has no source folder (a draft, or a block made for data imported before the canvas)."""
IMPORT_TARGET_UNSUPPORTED = "import_target_unsupported"
"""Refusal: importing into an existing task is not available yet (B6b)."""
IMPORT_RESULT_MISSING = "import_result_missing"
"""Failure: the done import activity names no task."""


def read_params(request: LaunchRequest) -> ImportParams:
    """Read and check the Import parameters of a block run.

    Args:
        request: The run; its ``run_input["params"]`` holds the node parameters.

    Returns:
        The parameters.

    Raises:
        TaskError: With ``validation_error`` and the first offending field when a value is not valid.
    """
    raw = request.run_input.get("params")
    try:
        return ImportParams.model_validate(raw if isinstance(raw, Mapping) else {})
    except ValidationError as error:
        first = error.errors()[0]
        field = ".".join(str(part) for part in first["loc"]) or "params"
        raise TaskError(TaskErrorCode.VALIDATION, str(first["msg"]), {"field": field}) from error


def import_spec(params: ImportParams) -> ImportSpec:
    """Turn the block parameters into today's import request.

    Args:
        params: Checked Import parameters.

    Returns:
        The request: a new task (named after the source unless a name is given), sampled by time
        unless every N-th frame is asked for.

    Raises:
        AppError: With ``import_no_source`` without a source path, ``import_target_unsupported`` for an
            existing task.
    """
    if params.source_path is None:
        raise AppError(IMPORT_NO_SOURCE, {"field": "source_path"}, "the block has no source folder")
    if isinstance(params.target, ExistingTaskTarget):
        raise AppError(
            IMPORT_TARGET_UNSUPPORTED, {"field": "target"}, "importing into an existing task is not available"
        )
    spec = ImportSpec(
        path=params.source_path,
        name=params.target.name,
        job_size=params.job_size,
        frame_format=params.frame_format,
    )
    if isinstance(params.sampling, EveryNthSampling):
        return replace(spec, every_nth=params.sampling.n)
    return replace(spec, target_fps=params.sampling.fps)


def task_ids(activity: Mapping[str, Any]) -> list[str]:
    """Read the tasks a done ``data.import`` activity created.

    Args:
        activity: The done activity as JSON values; its ``result`` comes from ``finalise_import``.

    Returns:
        The id of the created task, as a one-element list.

    Raises:
        AppError: With ``import_result_missing`` when the result names no task.
    """
    result = activity.get("result")
    task_id = result.get("task_id") if isinstance(result, Mapping) else None
    if not isinstance(task_id, str) or not task_id:
        raise AppError(IMPORT_RESULT_MISSING, {}, "the import activity names no task")
    return [task_id]


class ImportBlockService:
    """Launches and collects Import block runs (a ``BlockService``, ``pipeline/launch.py``)."""

    def __init__(self, runner: ActivityRunner, allowed_roots: Sequence[Path] = ()) -> None:
        """Keep what launching needs.

        Args:
            runner: Activity runner of the server.
            allowed_roots: Folders the source must be inside; empty allows any (as the Data import,
                ``web/api/imports.py``).
        """
        self._runner = runner
        self._allowed_roots = tuple(allowed_roots)

    def launch(self, request: LaunchRequest) -> str:
        """Submit the ``data.import`` activity of a block run.

        Args:
            request: The run to start.

        Returns:
            The id of the submitted activity.

        Raises:
            AppError: When the parameters or the source path are refused (nothing is submitted).
        """
        params = import_params(import_spec(read_params(request)), self._allowed_roots)
        activity = self._runner.submit(
            DATA_IMPORT_KIND,
            request.activity_params(params),
            project_id=request.project_id,
            priority=ActivityPriority.NORMAL,
        )
        return activity.id

    def collect(self, request: LaunchRequest, activity: Mapping[str, Any]) -> BlockOutcome:
        """Give the outputs of a done Import run.

        Args:
            request: The run, as it was launched.
            activity: The done activity as JSON values.

        Returns:
            ``{"task_ids": [...]}`` and no output artifacts: the output is the project's task rows.

        Raises:
            AppError: With ``import_result_missing`` when the result names no task.
        """
        return BlockOutcome({TASK_IDS_OUTPUT: task_ids(activity)})
