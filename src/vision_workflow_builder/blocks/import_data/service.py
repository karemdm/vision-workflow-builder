"""Server side of the Import block: today's ``data.import`` activity, launched and collected for a block run.

A run reads the node parameters from its ``input/input.json`` (``params``), turns them into today's
``ImportSpec`` and submits the ``data.import`` activity through ``tasks/importing.py``, so the path rules,
limits and folder-name default stay those of the Data import (docs/design/13-slice1-contracts.md §5.1).
The activity's finaliser creates the task; ``collect`` maps the task to the run's ``task_ids`` output.
Importing into an existing task adds the items at its end (``tasks/import_apply.py``); a run is refused
with ``import_task_busy`` while another import into the same task is waiting or running. ``check`` makes
the same checks before the run endpoint accepts a run (B8b); a block without a source folder is refused
there with ``input_not_ready`` and ``field = source_path`` (13 §7.2: running a block checks its parameters).
"""

from collections.abc import Mapping, Sequence
from dataclasses import replace
from pathlib import Path
from typing import Any

from pydantic import ValidationError

from vision_workflow_builder.activities.kinds import DATA_IMPORT_KIND
from vision_workflow_builder.activities.models import TERMINAL_STATUSES, ActivityPriority, ActivityStatus
from vision_workflow_builder.activities.runner import ActivityRunner
from vision_workflow_builder.blocks.import_data.params import (
    EveryNthSampling,
    ExistingTaskTarget,
    ImportParams,
)
from vision_workflow_builder.core.errors import AppError
from vision_workflow_builder.pipeline.launch import BLOCK_RUN_PARAM, BlockOutcome, LaunchRequest
from vision_workflow_builder.tasks.errors import TaskError, TaskErrorCode
from vision_workflow_builder.tasks.import_apply import TARGET_TASK_PARAM
from vision_workflow_builder.tasks.importing import ImportSpec, import_params

TASK_IDS_OUTPUT = "task_ids"
"""Key of the run's ``outputs`` that lists the tasks the run created."""
IMPORT_NO_SOURCE = "import_no_source"
"""Refusal: the block has no source folder (a draft, or a block made for data imported before the canvas)."""
IMPORT_TASK_BUSY = "import_task_busy"
"""Refusal: another import into the same existing task is waiting or running."""
IMPORT_RESULT_MISSING = "import_result_missing"
"""Failure: the done import activity names no task."""
INPUT_NOT_READY = "input_not_ready"
"""Refusal of the run endpoint for a block that lacks a parameter it needs to run (13 §7.2)."""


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
        The request: a task named after the source unless a name is given (an existing task keeps its
        name), sampled by time unless every N-th frame is asked for.

    Raises:
        AppError: With ``import_no_source`` without a source path.
    """
    if params.source_path is None:
        raise AppError(IMPORT_NO_SOURCE, {"field": "source_path"}, "the block has no source folder")
    spec = ImportSpec(
        path=params.source_path,
        name=None if isinstance(params.target, ExistingTaskTarget) else params.target.name,
        job_size=params.job_size,
        frame_format=params.frame_format,
        predict_only=params.predict_only,
    )
    if isinstance(params.sampling, EveryNthSampling):
        return replace(spec, every_nth=params.sampling.n)
    return replace(spec, target_fps=params.sampling.fps)


def check_task_free(runner: ActivityRunner, request: LaunchRequest, task_id: str) -> None:
    """Refuse an import into a task while another import into it has not finished.

    Args:
        runner: Activity runner of the server.
        request: The run about to start; an activity of the same block run (a restart) does not count.
        task_id: The existing task the run adds to.

    Raises:
        AppError: With ``import_task_busy`` when another unfinished ``data.import`` activity adds to the task.
    """
    unfinished = [status for status in ActivityStatus if status not in TERMINAL_STATUSES]
    for activity in runner.scheduler.list_activities(statuses=unfinished):
        if (
            activity.kind == DATA_IMPORT_KIND
            and activity.params.get(TARGET_TASK_PARAM) == task_id
            and activity.params.get(BLOCK_RUN_PARAM) != request.block_run_id
        ):
            raise AppError(IMPORT_TASK_BUSY, {"task_id": task_id}, "another import is writing this task")


def task_ids(activity: Mapping[str, Any]) -> list[str]:
    """Read the tasks a done ``data.import`` activity created.

    Args:
        activity: The done activity as JSON values; its ``result`` comes from ``finalise_import``.

    Returns:
        The id of the created or extended task, as a one-element list.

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

    def activity_params(self, request: LaunchRequest) -> dict[str, Any]:
        """Check a run and build the parameters of its ``data.import`` activity.

        Args:
            request: The run.

        Returns:
            The activity parameters (without the block run id).

        Raises:
            AppError: When the parameters or the source path are refused, or another import is writing the
                target task.
        """
        block = read_params(request)
        params = import_params(import_spec(block), self._allowed_roots)
        if isinstance(block.target, ExistingTaskTarget):
            check_task_free(self._runner, request, block.target.task_id)
            params[TARGET_TASK_PARAM] = block.target.task_id
        return params

    def check(self, request: LaunchRequest, *, upstream_ready: bool) -> None:
        """Refuse a run before it is accepted (``CheckedBlockService``).

        Args:
            request: The run as it would be launched.
            upstream_ready: Unused: Import has no input.

        Raises:
            AppError: ``input_not_ready`` (``block_id``, ``field``) without a source folder, else the refusals
                of ``launch``.
        """
        if read_params(request).source_path is None:
            raise AppError(
                INPUT_NOT_READY,
                {"block_id": request.block_id, "field": "source_path"},
                "the block has no source folder",
            )
        self.activity_params(request)

    def launch(self, request: LaunchRequest) -> str:
        """Submit the ``data.import`` activity of a block run.

        Args:
            request: The run to start.

        Returns:
            The id of the submitted activity.

        Raises:
            AppError: When the parameters or the source path are refused, or another import is writing the
                target task (nothing is submitted).
        """
        params = self.activity_params(request)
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
