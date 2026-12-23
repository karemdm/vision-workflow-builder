"""Iterate and save video frames with a sampling policy."""

import math
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from enum import StrEnum
from pathlib import Path

import av
from PIL import Image

from vision_workflow_builder.media.errors import MediaError, MediaErrorCode
from vision_workflow_builder.media.probe import normalize_rotation, require_file

DEFAULT_JPEG_QUALITY = 90
ROTATIONS = {
    0: None,
    90: Image.Transpose.ROTATE_90,
    180: Image.Transpose.ROTATE_180,
    270: Image.Transpose.ROTATE_270,
}


@dataclass(frozen=True)
class SamplingPolicy:
    """Which frames of a video to extract.

    Attributes:
        every_nth: Keep every N-th frame (1 keeps all). Ignored when ``target_fps`` is set.
        target_fps: Keep about this many frames per second of video time.
        max_frames: Stop after this many kept frames; ``None`` for no limit.
    """

    every_nth: int = 1
    target_fps: float | None = None
    max_frames: int | None = None

    def __post_init__(self) -> None:
        """Validate the policy.

        Raises:
            MediaError: When a value is out of range.
        """
        if self.every_nth < 1:
            raise MediaError(MediaErrorCode.INVALID_ARGUMENT, "every_nth must be at least 1")
        if self.target_fps is not None and not (math.isfinite(self.target_fps) and self.target_fps > 0):
            raise MediaError(MediaErrorCode.INVALID_ARGUMENT, "target_fps must be a positive finite number")
        if self.max_frames is not None and self.max_frames < 0:
            raise MediaError(MediaErrorCode.INVALID_ARGUMENT, "max_frames must not be negative")


class FrameFormat(StrEnum):
    """Image format used to save extracted frames."""

    PNG = "png"
    JPEG = "jpg"


def is_selected(policy: SamplingPolicy, index: int, timestamp_s: float, kept: int) -> bool:
    """Decide whether a decoded frame is kept.

    Args:
        policy: Sampling policy.
        index: Zero-based index of the decoded frame.
        timestamp_s: Time of the frame in seconds, counted from the first decoded frame.
        kept: Number of frames kept so far.

    Returns:
        ``True`` when the frame should be yielded.
    """
    if policy.target_fps is not None:
        return timestamp_s >= kept / policy.target_fps - 1e-6
    return index % policy.every_nth == 0


def upright(image: Image.Image, rotation: float) -> Image.Image:
    """Rotate a decoded frame counter-clockwise by the display rotation so it appears upright.

    Args:
        image: Frame as stored in the video.
        rotation: Display rotation in degrees, positive counter-clockwise, rounded to a quarter turn.

    Returns:
        The rotated image, or the same image when no rotation is needed.
    """
    transpose = ROTATIONS[normalize_rotation(rotation)]
    return image if transpose is None else image.transpose(transpose)


def iter_frames(
    path: Path | str,
    policy: SamplingPolicy | None = None,
    should_stop: Callable[[], bool] | None = None,
) -> Iterator[tuple[int, float, Image.Image]]:
    """Decode a video and yield the frames the policy selects.

    The index counts every decoded frame, not only the kept ones. ``target_fps`` sampling counts time
    from the first decoded frame, so streams that do not start at zero are not oversampled.
    A missing timestamp is replaced by ``index / fps``. ``should_stop`` is checked before each frame is
    processed, so cancelling ends the iteration cleanly without raising.

    Args:
        path: Video file.
        policy: Sampling policy; defaults to every frame.
        should_stop: Callable that returns ``True`` to cancel.

    Yields:
        Tuples of frame index, timestamp in seconds and the frame as an upright RGB image (the
        container's display rotation is applied).

    Raises:
        MediaError: When the file is missing or cannot be decoded.
    """
    source = Path(path)
    require_file(source)
    active = policy or SamplingPolicy()
    kept = 0
    first_timestamp: float | None = None
    try:
        with av.open(str(source)) as container:
            if not container.streams.video:
                raise MediaError(MediaErrorCode.NO_VIDEO_STREAM, f"No video stream in {source}", source)
            fps = float(container.streams.video[0].average_rate or 0)
            for index, frame in enumerate(container.decode(video=0)):
                if (active.max_frames is not None and kept >= active.max_frames) or (
                    should_stop is not None and should_stop()
                ):
                    return
                timestamp_s = float(frame.time) if frame.time is not None else (index / fps if fps else 0.0)
                if first_timestamp is None:
                    first_timestamp = timestamp_s
                if is_selected(active, index, timestamp_s - first_timestamp, kept):
                    kept += 1
                    yield index, timestamp_s, upright(frame.to_image(), frame.rotation)
    except av.FFmpegError as error:
        raise MediaError(MediaErrorCode.CORRUPT, f"Cannot decode video {source}: {error}", source) from error


def save_frame(
    image: Image.Image,
    directory: Path | str,
    index: int,
    frame_format: FrameFormat = FrameFormat.PNG,
    quality: int = DEFAULT_JPEG_QUALITY,
) -> Path:
    """Save a frame as ``frame_{index:08d}.<ext>``, creating the directory when needed.

    Args:
        image: Frame to save.
        directory: Target directory.
        index: Frame index used in the file name.
        frame_format: PNG (lossless) or JPEG.
        quality: JPEG quality from 1 to 95; ignored for PNG.

    Returns:
        The path of the written file.

    Raises:
        MediaError: When the quality is out of range.
    """
    if frame_format is FrameFormat.JPEG and not 1 <= quality <= 95:
        raise MediaError(MediaErrorCode.INVALID_ARGUMENT, "quality must be between 1 and 95")
    target_dir = Path(directory)
    target_dir.mkdir(parents=True, exist_ok=True)
    target = target_dir / f"frame_{index:08d}.{frame_format.value}"
    if frame_format is FrameFormat.JPEG:
        image.convert("RGB").save(target, format="JPEG", quality=quality)
    else:
        image.save(target, format="PNG")
    return target
