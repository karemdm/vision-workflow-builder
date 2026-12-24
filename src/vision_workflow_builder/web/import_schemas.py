"""Request and response models of the import endpoints."""

from typing import Annotated, Literal

from pydantic import Field

from vision_workflow_builder.tasks.import_preview import ImportPreview
from vision_workflow_builder.tasks.importing import (
    DEFAULT_NEAR_DUPLICATE_DISTANCE,
    MAX_NEAR_DUPLICATE_DISTANCE,
    MAX_TARGET_FPS,
    ImportSpec,
)
from vision_workflow_builder.tasks.models import JOB_SIZE, MAX_JOB_SIZE
from vision_workflow_builder.web.schemas import StrictModel

MAX_PATH_LENGTH = 4096
MAX_NAME_LENGTH = 200
MAX_COUNT = 1_000_000_000


class ImportRequest(StrictModel):
    """What to import; the body of both the preview and the start endpoint.

    Attributes:
        path: Absolute path of a folder of images or one video file.
        name: Name of the new task; defaults to the folder or file name.
        job_size: Items per annotation job.
        recursive: Whether a folder is scanned including its sub-folders.
        target_fps: Frames per second of video time to keep (video only).
        every_nth: Keep every N-th frame instead of using ``target_fps`` (video only).
        max_frames: Stop after this many frames (video only).
        frame_format: ``jpg`` or ``png`` for extracted frames (video only).
        near_duplicate_distance: Largest perceptual-hash distance that groups two items.
    """

    path: Annotated[str, Field(min_length=1, max_length=MAX_PATH_LENGTH)]
    name: Annotated[str, Field(max_length=MAX_NAME_LENGTH)] | None = None
    job_size: Annotated[int, Field(ge=1, le=MAX_JOB_SIZE)] = JOB_SIZE
    recursive: bool = True
    target_fps: Annotated[float, Field(gt=0, le=MAX_TARGET_FPS, allow_inf_nan=False)] = 1.0
    every_nth: Annotated[int, Field(ge=1, le=MAX_COUNT)] | None = None
    max_frames: Annotated[int, Field(ge=1, le=MAX_COUNT)] | None = None
    frame_format: Literal["jpg", "png"] = "jpg"
    near_duplicate_distance: Annotated[int, Field(ge=0, le=MAX_NEAR_DUPLICATE_DISTANCE)] = (
        DEFAULT_NEAR_DUPLICATE_DISTANCE
    )

    def to_spec(self) -> ImportSpec:
        """Convert the body to the domain request.

        Returns:
            The import spec.
        """
        return ImportSpec(**self.model_dump())


class VideoPreview(StrictModel):
    """Properties of the probed video.

    Attributes:
        width: Width in pixels as people see it.
        height: Height in pixels as people see it.
        fps: Frames per second.
        duration_s: Duration in seconds.
        frame_count: Frames (estimated when the container does not say).
        rotation: Display rotation in degrees.
    """

    width: int
    height: int
    fps: float
    duration_s: float
    frame_count: int
    rotation: int


class ImportPreviewResponse(StrictModel):
    """What an import would do.

    Attributes:
        kind: ``folder`` or ``video``.
        name: Default task name.
        files: Supported files found (folder) or 1 (video).
        unsupported: Files a folder import would skip; 0 for a video.
        video: Properties of the video, ``None`` for a folder.
        estimated_items: Images, or frames kept by the sampling policy.
        estimated_jobs: Jobs the items make.
        estimated_bytes: Rough disk use in the workspace.
        samples: Up to six relative paths or frame indexes.
        truncated: Whether the folder scan stopped early; the numbers then describe what was seen.
    """

    kind: Literal["folder", "video"]
    name: str
    files: int
    unsupported: int
    video: VideoPreview | None
    estimated_items: int
    estimated_jobs: int
    estimated_bytes: int
    samples: list[str]
    truncated: bool = False

    @classmethod
    def from_preview(cls, preview: ImportPreview) -> "ImportPreviewResponse":
        """Build the response from the domain preview.

        Args:
            preview: Result of ``preview_import``.

        Returns:
            The response model.
        """
        info = preview.video
        video = (
            None
            if info is None
            else VideoPreview(
                width=info.width,
                height=info.height,
                fps=info.fps,
                duration_s=info.duration_s,
                frame_count=info.frame_count,
                rotation=info.rotation,
            )
        )
        return cls(
            kind="video" if video else "folder",
            name=preview.name,
            files=preview.files,
            unsupported=preview.unsupported,
            video=video,
            estimated_items=preview.estimated_items,
            estimated_jobs=preview.estimated_jobs,
            estimated_bytes=preview.estimated_bytes,
            samples=list(preview.samples),
            truncated=preview.truncated,
        )
