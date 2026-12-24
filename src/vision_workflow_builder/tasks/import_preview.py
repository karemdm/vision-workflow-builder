"""Preview of a data import: what a folder or video would give, without decoding or copying anything.

Folders are only listed and their files measured, within a bound (``MAX_PREVIEW_FILES`` entries and
``PREVIEW_SECONDS`` seconds; the preview says ``truncated`` when it stopped early). Videos are probed
(container header) and the frames the sampling policy would keep are counted from the frame rate with
arithmetic, never decoded. The numbers are estimates.
"""

import logging
import math
import time
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from vision_workflow_builder.media.errors import MediaError
from vision_workflow_builder.media.formats import MediaKind, classify_path
from vision_workflow_builder.media.frames import SamplingPolicy, is_selected
from vision_workflow_builder.media.probe import VideoInfo, probe_video
from vision_workflow_builder.tasks.importing import ImportSpec, import_params, invalid
from vision_workflow_builder.tasks.models import SourceKind
from vision_workflow_builder.workers.import_scan import ImportBatch, list_folder

LOGGER = logging.getLogger(__name__)
MAX_PREVIEW_FILES = 100_000
PREVIEW_SECONDS = 5.0
TIME_SLACK_SECONDS = 1e-6  # the tolerance ``is_selected`` allows for ``target_fps``
UNREADABLE_VIDEO = "cannot read the video"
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
        truncated: Whether a folder scan stopped early; the numbers then describe what was seen.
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
    truncated: bool = False


@dataclass
class ScanBudget:
    """Bound of a folder scan: how many entries and how long.

    Attributes:
        max_entries: Entries (folders and files) to look at before stopping.
        seconds: Time to spend before stopping.
        clock: Monotonic clock, replaceable in tests.
        seen: Entries looked at so far.
        exhausted: Whether the scan was told to stop.
    """

    max_entries: int
    seconds: float
    clock: Callable[[], float] = time.monotonic
    seen: int = 0
    exhausted: bool = False
    started: float = field(init=False)

    def __post_init__(self) -> None:
        """Start the timer."""
        self.started = self.clock()

    def __call__(self) -> bool:
        """Count one more entry and tell whether the scan has to stop.

        Returns:
            ``True`` once the entry or time limit is passed.
        """
        self.seen += 1
        if self.seen > self.max_entries or self.clock() - self.started > self.seconds:
            self.exhausted = True
        return self.exhausted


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


def keeps_frame(policy: SamplingPolicy, fps: float, index: int, kept: int) -> bool:
    """Ask ``is_selected`` about a frame, with its time taken from the frame rate.

    Args:
        policy: Sampling policy of the import.
        fps: Frame rate of the video (``0`` when unknown: every frame is at time zero).
        index: Frame index.
        kept: Frames kept before it.

    Returns:
        Whether the frame is kept.
    """
    return is_selected(policy, index, index / fps if fps > 0 else 0.0, kept)


def selected_index(policy: SamplingPolicy, fps: float, kept: int, after: int) -> int:
    """Find the first frame after ``after`` that the policy keeps as frame number ``kept``.

    The index is estimated with arithmetic and then settled with ``is_selected`` itself, so it
    agrees with the extraction to the last rounding.

    Args:
        policy: Sampling policy of the import.
        fps: Frame rate of the video (``0`` when unknown).
        kept: Frames kept before this one.
        after: Index of the previous kept frame (``-1`` for none).

    Returns:
        The frame index.
    """
    if policy.target_fps is None:
        return -(-(after + 1) // policy.every_nth) * policy.every_nth
    guess = after + 1
    if fps > 0:
        guess = max(guess, math.ceil((kept / policy.target_fps - TIME_SLACK_SECONDS) * fps))

    while guess - 1 > after and keeps_frame(policy, fps, guess - 1, kept):
        guess -= 1
    while not keeps_frame(policy, fps, guess, kept):
        guess += 1
    return guess


def kept_count(policy: SamplingPolicy, info: VideoInfo) -> int:
    """Count the frames a sampling policy keeps, in constant time.

    Args:
        policy: Sampling policy of the import.
        info: Probed video.

    Returns:
        The number of frames ``is_selected`` keeps over the whole video, up to ``max_frames``.
    """
    frames = info.frame_count
    if frames <= 0:
        return 0
    if policy.target_fps is None:
        total = -(-frames // policy.every_nth)
    elif info.fps <= 0:  # every frame is at time zero
        total = int(TIME_SLACK_SECONDS * policy.target_fps) + 1
    elif policy.target_fps >= info.fps:  # at most one frame is due per frame, so none is skipped
        total = frames
    else:
        total = int(((frames - 1) / info.fps + TIME_SLACK_SECONDS) * policy.target_fps) + 1
    total = min(total, frames)
    return total if policy.max_frames is None else min(total, policy.max_frames)


def kept_frames(policy: SamplingPolicy, info: VideoInfo) -> tuple[int, list[int]]:
    """Count the frames a sampling policy keeps and name the first ones, without decoding.

    Args:
        policy: Sampling policy of the import.
        info: Probed video.

    Returns:
        The number of frames kept and the indexes of the first ones (at most ``SAMPLE_COUNT``).
    """
    total = kept_count(policy, info)
    first: list[int] = []
    for kept in range(min(total, SAMPLE_COUNT)):
        first.append(selected_index(policy, info.fps, kept, first[-1] if first else -1))
    return total, first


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
    budget = ScanBudget(MAX_PREVIEW_FILES, PREVIEW_SECONDS)
    images = list_folder(folder, recursive, batch, budget)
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
        budget.exhausted,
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
        LOGGER.warning("cannot preview the video %s: %s", video, error)
        raise invalid(UNREADABLE_VIDEO, "path") from error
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
