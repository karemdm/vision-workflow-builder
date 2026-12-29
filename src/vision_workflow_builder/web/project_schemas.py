"""Request and response schemas of the project, task, job and item endpoints."""

from datetime import datetime
from typing import Annotated, Any

from pydantic import Field

from vision_workflow_builder.pipeline.project_words import PipelineWord
from vision_workflow_builder.projects.models import MAX_COLOR_LENGTH, MAX_DESCRIPTION_LENGTH, MAX_NAME_LENGTH
from vision_workflow_builder.storage.pagination import Page
from vision_workflow_builder.tasks.models import (
    MAX_ASSIGNEE_LENGTH,
    MAX_COMMENT_LENGTH,
    ItemKind,
    JobAction,
    JobStage,
    JobState,
    SourceKind,
)
from vision_workflow_builder.web.schemas import StrictModel

# Request limits are looser than the service limits so the service answers with its own coded errors;
# they only stop absurdly large bodies early.
NAME_CAP = MAX_NAME_LENGTH * 10
DESCRIPTION_CAP = MAX_DESCRIPTION_LENGTH * 10
MAX_CLASSES = 1000
CAPPED_ID = Annotated[str, Field(max_length=100)]


class Paged[T](StrictModel):
    """One page of any list endpoint.

    Attributes:
        items: Items of the page.
        next_cursor: Cursor of the next page, ``None`` on the last page.
        total: Number of matching items (capped).
        total_is_estimate: Whether ``total`` hit the cap.
    """

    items: list[T]
    next_cursor: str | None
    total: int
    total_is_estimate: bool


class ProjectResponse(StrictModel):
    """A project.

    Attributes:
        id: Unique identifier.
        name: Name, unique among active projects.
        description: Free-text description, if any.
        archived: Whether the project is archived.
        created_at: Creation time (UTC).
        updated_at: Time of the last change (UTC).
    """

    id: str
    name: str
    description: str | None
    archived: bool
    created_at: datetime
    updated_at: datetime


class ProjectCountsResponse(StrictModel):
    """What a project holds.

    Attributes:
        tasks: Number of tasks.
        items: Number of images and video frames.
        classes: Number of active classes.
    """

    tasks: int
    items: int
    classes: int


class ProjectSummaryResponse(ProjectResponse):
    """A project as the Home list shows it.

    Attributes:
        counts: Tasks, items and classes.
        labeled_share: Share of items with a human label from 0 to 1; ``None`` before annotation exists.
        pipeline_state: ``failed``, ``running``, ``waiting_for_you``, ``needs_run``, ``up_to_date``,
            ``not_run`` or ``empty``.
        running_blocks: Blocks queued, waiting for their inputs or running.
        bytes: Cached bytes of the run files (inputs, outputs and temporary files).
    """

    counts: ProjectCountsResponse
    labeled_share: float | None
    pipeline_state: PipelineWord
    running_blocks: int
    bytes: int


class TrashedProjectResponse(StrictModel):
    """A project in the trash.

    Attributes:
        id: Unique identifier.
        name: Its name.
        description: Its description, if any.
        archived: Whether it was archived before it was moved to the trash.
        deleted_at: When it was moved to the trash (UTC).
        bytes: Bytes a delete for good frees.
    """

    id: str
    name: str
    description: str | None
    archived: bool
    deleted_at: datetime
    bytes: int


class TrashSummaryResponse(StrictModel):
    """The whole trash at a glance.

    Attributes:
        projects: Number of projects in the trash.
        bytes: Bytes emptying the trash frees.
    """

    projects: int
    bytes: int


class DeleteImpactResponse(StrictModel):
    """What goes with a project moved to the trash.

    Attributes:
        tasks: Number of tasks.
        items: Number of images and frames.
        runs: Number of block runs.
        bytes: Bytes a delete for good frees.
        active_activities: Activities of the project queued or running now.
    """

    tasks: int
    items: int
    runs: int
    bytes: int
    active_activities: int


class RestoreProjectRequest(StrictModel):
    """Body that restores a project from the trash.

    Attributes:
        name: New name, or ``None`` to keep its own (the service trims it and enforces its length).
    """

    name: Annotated[str, Field(max_length=NAME_CAP)] | None = None


class ClassResponse(StrictModel):
    """A class of a project's catalog.

    Attributes:
        id: Unique identifier.
        project_id: Owning project.
        name: Class name.
        color: Display color, if any.
        position: Place in the catalog.
        archived: Whether the class was dropped from the active catalog.
    """

    id: str
    project_id: str
    name: str
    color: str | None
    position: int
    archived: bool


class TaskResponse(StrictModel):
    """A task.

    Attributes:
        id: Unique identifier.
        project_id: Owning project.
        name: Task name.
        source_kind: Where the data came from.
        job_size: Maximum items per job.
        item_count: Number of items.
        job_count: Number of annotation jobs.
        jobs_accepted: Number of jobs in the accepted stage.
        created_at: Creation time (UTC).
        updated_at: Time of the last change (UTC).
    """

    id: str
    project_id: str
    name: str
    source_kind: SourceKind
    job_size: int
    item_count: int
    job_count: int
    jobs_accepted: int
    created_at: datetime
    updated_at: datetime


class JobCommentResponse(StrictModel):
    """A comment left while moving a job.

    Attributes:
        at: Time of the comment (ISO 8601).
        action: Action that carried it.
        text: The comment.
    """

    at: str
    action: str
    text: str


class JobResponse(StrictModel):
    """An annotation job.

    Attributes:
        id: Unique identifier.
        task_id: Owning task.
        sequence: Order within the task.
        start_position: Position of its first item.
        item_count: Number of items it covers.
        stage: Stage.
        state: State inside the stage.
        assignee: Free-text assignee, if any.
        comments: Comments in order.
        created_at: Creation time (UTC).
        updated_at: Time of the last change (UTC).
    """

    id: str
    task_id: str
    sequence: int
    start_position: int
    item_count: int
    stage: JobStage
    state: JobState
    assignee: str | None
    comments: list[JobCommentResponse]
    created_at: datetime
    updated_at: datetime


class ItemResponse(StrictModel):
    """An image or a video frame.

    Attributes:
        id: Unique identifier.
        task_id: Owning task.
        kind: Image or frame.
        position: Order within the task.
        blob_hash: Hash of the stored file.
        size_bytes: File size.
        source_name: Original file name.
        source_path: Original relative path, if any.
        video_id: Source video of a frame.
        frame_index: Frame number in the video.
        timestamp_seconds: Time of the frame in the video.
    """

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


class CreateProjectRequest(StrictModel):
    """Body that creates a project.

    Attributes:
        name: The name (the service trims it and enforces its length).
        description: Optional description (the service trims it and enforces its length).
    """

    name: Annotated[str, Field(max_length=NAME_CAP)]
    description: Annotated[str, Field(max_length=DESCRIPTION_CAP)] | None = None


class UpdateProjectRequest(StrictModel):
    """Body that edits a project; a field left out stays unchanged.

    Attributes:
        name: New name, if it changes.
        description: New description, if it changes; ``null`` or blank clears it.
    """

    name: Annotated[str, Field(max_length=NAME_CAP)] | None = None
    description: Annotated[str, Field(max_length=DESCRIPTION_CAP)] | None = None


class ClassSpecRequest(StrictModel):
    """Desired state of one catalog entry.

    Attributes:
        name: Class name.
        color: Display color, if any.
        id: Identifier of an existing class; omit to create a new one.
    """

    name: Annotated[str, Field(max_length=NAME_CAP)]
    color: Annotated[str, Field(max_length=MAX_COLOR_LENGTH * 4)] | None = None
    id: CAPPED_ID | None = None


class ClassesRequest(StrictModel):
    """Desired active catalog.

    Attributes:
        classes: Entries in the wanted order; active classes left out are archived.
    """

    classes: Annotated[list[ClassSpecRequest], Field(max_length=MAX_CLASSES)]


class JobActionRequest(StrictModel):
    """Something a person does to a job.

    Attributes:
        action: The action.
        comment: Note kept with the job; required to reject.
    """

    action: JobAction
    comment: Annotated[str, Field(max_length=MAX_COMMENT_LENGTH * 10)] | None = None


class AssigneeRequest(StrictModel):
    """New assignee of a job.

    Attributes:
        assignee: Name of the person; ``null`` or blank clears it.
    """

    assignee: Annotated[str, Field(max_length=MAX_ASSIGNEE_LENGTH * 10)] | None


def page_of[T](page: Page, model: type[T]) -> Paged[Any]:
    """Convert a service page of views into a response page.

    Args:
        page: Page whose items are dataclass views.
        model: Response model of one item.

    Returns:
        The response page.
    """
    items = [model.model_validate(item, from_attributes=True) for item in page.items]  # type: ignore[attr-defined]
    return Paged[Any](
        items=items, next_cursor=page.next_cursor, total=page.total, total_is_estimate=page.total_is_estimate
    )
