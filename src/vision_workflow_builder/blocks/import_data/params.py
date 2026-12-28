"""Parameters of the Import block (docs/design/13-slice1-contracts.md §5.1).

The defaults and limits are today's import rules (``tasks/importing.py``, ``tasks/models.py``,
``web/import_schemas.py``); a test keeps them equal. ``source_path`` may be empty in a saved draft and
is required only to run; an Import block created by lazy conversion has ``adopted`` set and no source.
"""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field

DEFAULT_JOB_SIZE = 50
"""Items per annotation job by default."""
MAX_JOB_SIZE = 1000
"""Largest job size today's import accepts."""
MAX_TARGET_FPS = 1000.0
"""Largest frame rate a video may be sampled at."""
MAX_PATH_LENGTH = 4096
"""Longest source path accepted."""
MAX_NAME_LENGTH = 200
"""Longest task name accepted."""
MAX_TASK_ID_LENGTH = 64
"""Longest task id accepted."""
MAX_EVERY_NTH = 1_000_000_000
"""Largest frame step accepted."""


class ImportParamsModel(BaseModel):
    """Base of the Import parameter models: immutable, unknown fields refused."""

    model_config = ConfigDict(frozen=True, extra="forbid")


class NewTaskTarget(ImportParamsModel):
    """Import into a new task.

    Attributes:
        mode: ``"new"``.
        name: Task name; ``None`` names it after the source folder or file.
    """

    mode: Literal["new"] = "new"
    name: Annotated[str, Field(min_length=1, max_length=MAX_NAME_LENGTH)] | None = None


class ExistingTaskTarget(ImportParamsModel):
    """Add the items at the end of an existing task.

    Attributes:
        mode: ``"existing"``.
        task_id: Id of the task.
    """

    mode: Literal["existing"]
    task_id: Annotated[str, Field(min_length=1, max_length=MAX_TASK_ID_LENGTH)]


class TimeSampling(ImportParamsModel):
    """Keep about ``fps`` frames per second of video time.

    Attributes:
        by: ``"time"``.
        fps: Frames per second to keep.
    """

    by: Literal["time"] = "time"
    fps: Annotated[float, Field(gt=0, le=MAX_TARGET_FPS, allow_inf_nan=False)] = 1.0


class EveryNthSampling(ImportParamsModel):
    """Keep every ``n``-th frame of a video.

    Attributes:
        by: ``"every_nth"``.
        n: Frame step (1 keeps every frame).
    """

    by: Literal["every_nth"]
    n: Annotated[int, Field(ge=1, le=MAX_EVERY_NTH)]


ImportTarget = Annotated[NewTaskTarget | ExistingTaskTarget, Field(discriminator="mode")]
"""Where the items go."""
VideoSampling = Annotated[TimeSampling | EveryNthSampling, Field(discriminator="by")]
"""Which frames of a video are kept."""


class ImportParams(ImportParamsModel):
    """Parameters of an Import node.

    Attributes:
        source_path: Folder or video file on the server machine; required to run.
        target: New task (default, named after the source) or an existing task.
        job_size: Items per annotation job.
        sampling: Video sampling: by time (default one frame per second) or every N-th frame.
        frame_format: Image format of extracted video frames.
        output: Whether consumers read the items of all runs or of the last run only.
        adopted: Set on the block lazy conversion creates for data imported before the canvas.
        predict_only: For prediction only (decision 31): the imported images only receive predictions and
            stay out of the measure set and out of Annotate's queue.
    """

    source_path: Annotated[str, Field(min_length=1, max_length=MAX_PATH_LENGTH)] | None = None
    target: ImportTarget = NewTaskTarget()
    job_size: Annotated[int, Field(ge=1, le=MAX_JOB_SIZE)] = DEFAULT_JOB_SIZE
    sampling: VideoSampling = TimeSampling()
    frame_format: Literal["jpg", "png"] = "jpg"
    output: Literal["all_runs", "last_run"] = "all_runs"
    adopted: bool = False
    predict_only: bool = False
