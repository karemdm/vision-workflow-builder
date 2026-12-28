"""Enums, input specs and immutable views of tasks, jobs and items."""

from dataclasses import dataclass
from datetime import datetime
from enum import StrEnum

JOB_SIZE = 50
MAX_JOB_SIZE = 1000
MAX_ASSIGNEE_LENGTH = 200
MAX_COMMENT_LENGTH = 2000


class SourceKind(StrEnum):
    """Where the data of a task came from."""

    FOLDER = "folder"
    UPLOAD = "upload"
    VIDEO = "video"


class ItemKind(StrEnum):
    """Kind of an item."""

    IMAGE = "image"
    FRAME = "frame"


class JobStage(StrEnum):
    """Stage of an annotation job."""

    ANNOTATION = "annotation"
    VALIDATION = "validation"
    ACCEPTED = "accepted"


class JobState(StrEnum):
    """State of an annotation job inside its stage."""

    NEW = "new"
    IN_PROGRESS = "in_progress"
    COMPLETED = "completed"
    REJECTED = "rejected"


class JobAction(StrEnum):
    """Something a person does to a job."""

    START = "start"
    FINISH = "finish"
    ACCEPT = "accept"
    REJECT = "reject"


@dataclass(frozen=True)
class VideoSpec:
    """A source video of a new task; ``key`` links its frames in the same request."""

    key: str
    blob_hash: str
    size_bytes: int
    source_name: str
    duration_seconds: float | None = None


@dataclass(frozen=True)
class ItemSpec:
    """An image or a video frame of a new task."""

    kind: ItemKind
    blob_hash: str
    size_bytes: int
    source_name: str
    source_path: str | None = None
    video_key: str | None = None
    frame_index: int | None = None
    timestamp_seconds: float | None = None
    predict_only: bool = False


@dataclass(frozen=True)
class JobRange:
    """A slice of the ordered items of a task."""

    start: int
    count: int


@dataclass(frozen=True)
class TaskView:
    """A task as seen by callers."""

    id: str
    project_id: str
    name: str
    source_kind: SourceKind
    job_size: int
    item_count: int
    created_at: datetime
    updated_at: datetime


@dataclass(frozen=True)
class JobComment:
    """A comment left while moving a job."""

    at: str
    action: str
    text: str


@dataclass(frozen=True)
class JobView:
    """An annotation job as seen by callers."""

    id: str
    task_id: str
    sequence: int
    start_position: int
    item_count: int
    stage: JobStage
    state: JobState
    assignee: str | None
    comments: tuple[JobComment, ...]
    created_at: datetime
    updated_at: datetime


@dataclass(frozen=True)
class ItemView:
    """An image or a video frame as seen by callers."""

    id: str
    task_id: str
    kind: ItemKind
    position: int
    blob_hash: str
    size_bytes: int
    source_name: str
    source_path: str | None
    video_id: str | None
    frame_index: int | None
    timestamp_seconds: float | None
    predict_only: bool = False


@dataclass(frozen=True)
class NewTask:
    """Result of creating a task."""

    task: TaskView
    jobs: tuple[JobView, ...]
