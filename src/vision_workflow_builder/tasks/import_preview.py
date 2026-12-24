"""Preview of a data import: what a folder or video would give, without decoding or copying anything.

Folders are only listed and their files measured; videos are probed (container header) and the frames
the sampling policy would keep are counted from the frame rate, never decoded. The numbers are estimates.
"""

import math
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from vision_workflow_builder.media.errors import MediaError
from vision_workflow_builder.media.formats import MediaKind, classify_path
from vision_workflow_builder.media.frames import SamplingPolicy, is_selected
from vision_workflow_builder.media.probe import VideoInfo, probe_video
from vision_workflow_builder.tasks.importing import ImportSpec, import_params, invalid
from vision_workflow_builder.tasks.models import SourceKind
from vision_workflow_builder.workers.import_scan import ImportBatch, list_folder

SAMPLE_COUNT = 6
JPEG_BYTES_PER_PIXEL = 0.5
PNG_BYTES_PER_PIXEL = 2.0


@dataclass(frozen=True)
class ImportPreview:
    """What an import would do.

    Attributes:
        kind: ``folder`` or ``video``.
        name: Default task name.
        files: Supported files found (folder) or 1 (video).
        unsupported: Files a folder import would skip.
        video: Properties of the video, or ``None`` for a folder.
        estimated_items: Images, or frames the sampling policy keeps.
        estimated_jobs: Jobs the items make.
        estimated_bytes: Rough disk use in the workspace.
        samples: Up to ``SAMPLE_COUNT`` relative paths or frame indexes, as text.
    """

    kind: str
    name: str
    files: int
    unsupported: int
    video: VideoInfo | None
    estimated_items: int
    estimated_jobs: int
    estimated_bytes: int
    samples: tuple[str, ...]


def size_of(path: Path) -> int:
    """Return the size of a file, ``0`` when it cannot be read.

    Args:
        path: File to measure.

    Returns:
        Size in bytes.
    """
    try:
        return path.stat().st_size
    except OSError:
        return 0


def kept_frames(policy: SamplingPolicy, info: VideoInfo) -> tuple[int, list[int]]:
    """Count the frames a sampling policy keeps, from the frame rate alone.

    Args:
        policy: Sampling policy of the import.
        info: Probed video.

    Returns:
        The number of frames kept and the indexes of the first ones (at most ``SAMPLE_COUNT``).
    """
    kept = 0
    first: list[int] = []
    for index in range(info.frame_count):
        if policy.max_frames is not None and kept >= policy.max_frames:
            break
        if is_selected(policy, index, index / info.fps if info.fps > 0 else 0.0, kept):
            kept += 1
            if len(first) < SAMPLE_COUNT:
                first.append(index)
    return kept, first


def preview_folder(folder: Path, name: str, recursive: bool, job_size: int) -> ImportPreview:
    """Preview the import of a folder of images.

    Args:
        folder: Resolved folder.
        name: Default task name.
        recursive: Whether sub-folders are scanned.
        job_size: Items per job.

    Returns:
        The preview.
    """
    batch = ImportBatch()
    images = list_folder(folder, recursive, batch)
    return ImportPreview(
        SourceKind.FOLDER.value,
        name,
        len(images),
        len(batch.skipped),
        None,
        len(images),
        math.ceil(len(images) / job_size),
        sum(size_of(path) for path in images),
        tuple(path.relative_to(folder).as_posix() for path in images[:SAMPLE_COUNT]),
    )


def preview_video(video: Path, name: str, params: dict[str, Any]) -> ImportPreview:
    """Preview the import of one video.

    Args:
        video: Resolved video file.
        name: Default task name.
        params: Validated worker parameters (see ``import_params``).

    Returns:
        The preview.

    Raises:
        TaskError: With ``VALIDATION`` when the video cannot be read.
    """
    try:
        info = probe_video(video)
        every_nth = params["every_nth"]
        max_frames = params["max_frames"]
        policy = SamplingPolicy(
            every_nth=int(every_nth or 1),
            target_fps=None if every_nth else float(params["target_fps"]),
            max_frames=None if max_frames is None else int(max_frames),
        )
    except MediaError as error:
        raise invalid(f"cannot read the video: {error}", "path") from error
    items, first = kept_frames(policy, info)
    per_pixel = PNG_BYTES_PER_PIXEL if params["frame_format"] == "png" else JPEG_BYTES_PER_PIXEL
    frame_bytes = int(info.width * info.height * per_pixel)
    return ImportPreview(
        SourceKind.VIDEO.value,
        name,
        1,
        0,
        info,
        items,
        math.ceil(items / int(params["job_size"])),
        info.byte_size + items * frame_bytes,
        tuple(str(index) for index in first),
    )


def preview_import(spec: ImportSpec, allowed_roots: Sequence[Path] = ()) -> ImportPreview:
    """Validate an import request and describe what it would import.

    Args:
        spec: The request.
        allowed_roots: Folders the source must be inside; empty allows any.

    Returns:
        The preview.

    Raises:
        AppError: With ``path_unsafe`` when the path is unsafe.
        TaskError: With ``VALIDATION`` when a value is not valid or the video is unreadable.
        ProjectError: With ``VALIDATION`` when the name is invalid.
    """
    params = import_params(spec, allowed_roots)
    source = Path(str(params["path"]))
    name = str(params["name"])
    if classify_path(source) is MediaKind.VIDEO and source.is_file():
        return preview_video(source, name, params)
    return preview_folder(source, name, bool(params["recursive"]), int(params["job_size"]))
