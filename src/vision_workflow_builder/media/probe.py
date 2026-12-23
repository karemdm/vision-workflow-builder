"""Read the basic properties of image and video files without decoding them fully."""

import math
import struct
from dataclasses import dataclass
from fractions import Fraction
from pathlib import Path

import av
from PIL import Image, UnidentifiedImageError

from vision_workflow_builder.media.errors import MediaError, MediaErrorCode

EXIF_ORIENTATION_TAG = 0x0112
TRANSPOSED_ORIENTATIONS = frozenset({5, 6, 7, 8})
DISPLAY_MATRIX_FORMAT = "<9i"


@dataclass(frozen=True)
class ImageInfo:
    """Properties of an image file.

    Attributes:
        width: Width in pixels after applying the EXIF orientation.
        height: Height in pixels after applying the EXIF orientation.
        mode: Pillow mode of the stored pixels, for example ``RGB``.
        byte_size: File size in bytes.
    """

    width: int
    height: int
    mode: str
    byte_size: int


@dataclass(frozen=True)
class VideoInfo:
    """Properties of a video file.

    Attributes:
        width: Displayed width in pixels, after applying the rotation.
        height: Displayed height in pixels, after applying the rotation.
        fps: Average frames per second, ``0.0`` when unknown.
        frame_count: Number of frames, exact or estimated.
        frame_count_exact: ``True`` when the container reports the frame count.
        duration_s: Duration in seconds, ``0.0`` when unknown.
        codec: Codec name, for example ``h264``.
        byte_size: File size in bytes.
        rotation: Counter-clockwise rotation in degrees (0, 90, 180 or 270) that the container asks
            players to apply to the stored frames.
    """

    width: int
    height: int
    fps: float
    frame_count: int
    frame_count_exact: bool
    duration_s: float
    codec: str
    byte_size: int
    rotation: int = 0


def require_file(path: Path) -> int:
    """Check that a file exists.

    Args:
        path: File to check.

    Returns:
        The file size in bytes.

    Raises:
        MediaError: When the file does not exist.
    """
    if not path.is_file():
        raise MediaError(MediaErrorCode.NOT_FOUND, f"File not found: {path}", path)
    return path.stat().st_size


def probe_image(path: Path | str) -> ImageInfo:
    """Read the size and mode of an image, validating that it is not corrupt.

    Args:
        path: Image file.

    Returns:
        The image properties, with width and height swapped when EXIF says the image is rotated by
        90 degrees.

    Raises:
        MediaError: When the file is missing, not an image, or corrupt.
    """
    source = Path(path)
    byte_size = require_file(source)
    try:
        with Image.open(source) as image:
            image.load()
            width, height = image.size
            mode = image.mode
            orientation = image.getexif().get(EXIF_ORIENTATION_TAG)
    except (OSError, UnidentifiedImageError, SyntaxError, ValueError, Image.DecompressionBombError) as error:
        raise MediaError(MediaErrorCode.CORRUPT, f"Cannot read image {source}: {error}", source) from error
    if orientation in TRANSPOSED_ORIENTATIONS:
        width, height = height, width
    return ImageInfo(width=width, height=height, mode=mode, byte_size=byte_size)


def probe_video(path: Path | str) -> VideoInfo:
    """Read the properties of a video's first video stream.

    Args:
        path: Video file.

    Returns:
        The video properties. When the container does not report a frame count it is estimated from
        the duration and frame rate and ``frame_count_exact`` is ``False``.

    Raises:
        MediaError: When the file is missing, cannot be opened, or has no video stream.
    """
    source = Path(path)
    byte_size = require_file(source)
    try:
        with av.open(str(source)) as container:
            if not container.streams.video:
                raise MediaError(MediaErrorCode.NO_VIDEO_STREAM, f"No video stream in {source}", source)
            stream = container.streams.video[0]
            context = stream.codec_context
            fps = float(stream.average_rate or Fraction(0))
            duration_s = duration_seconds(stream, container)
            exact = stream.frames > 0
            frame_count = stream.frames if exact else round(duration_s * fps)
            rotation = display_rotation(context.coded_side_data.get("display_matrix"))
            swapped = rotation in (90, 270)
            return VideoInfo(
                width=context.height if swapped else context.width,
                height=context.width if swapped else context.height,
                fps=fps,
                frame_count=frame_count,
                frame_count_exact=exact,
                duration_s=duration_s,
                codec=context.name,
                byte_size=byte_size,
                rotation=rotation,
            )
    except av.FFmpegError as error:
        raise MediaError(MediaErrorCode.CORRUPT, f"Cannot read video {source}: {error}", source) from error


def display_rotation(raw: bytes | None) -> int:
    """Read the rotation from a stream's display matrix.

    PyAV 19 exposes the matrix as the raw 36 bytes (nine little-endian 16.16 fixed-point integers,
    the ``AV_PKT_DATA_DISPLAYMATRIX`` layout) under ``codec_context.coded_side_data["display_matrix"]``.
    The angle is the counter-clockwise rotation FFmpeg's ``av_display_rotation_get`` returns; flips
    are ignored and angles that are not a multiple of 90 are rounded to the nearest quarter turn.

    Args:
        raw: The ``display_matrix`` side data, or ``None`` when the stream has none.

    Returns:
        The counter-clockwise rotation in degrees: 0, 90, 180 or 270.
    """
    if raw is None or len(raw) != struct.calcsize(DISPLAY_MATRIX_FORMAT):
        return 0
    matrix = struct.unpack(DISPLAY_MATRIX_FORMAT, raw)
    scale = math.hypot(matrix[0], matrix[3]), math.hypot(matrix[1], matrix[4])
    if not all(scale):
        return 0
    angle = -math.degrees(math.atan2(matrix[1] / scale[1], matrix[0] / scale[0]))
    return normalize_rotation(angle)


def normalize_rotation(degrees: float) -> int:
    """Round an angle to the nearest quarter turn in ``[0, 360)``.

    Args:
        degrees: Angle in degrees, positive counter-clockwise.

    Returns:
        0, 90, 180 or 270.
    """
    return round(degrees / 90) % 4 * 90


def duration_seconds(stream: av.video.stream.VideoStream, container: av.container.InputContainer) -> float:
    """Work out a video's duration from the stream, falling back to the container.

    Args:
        stream: The video stream.
        container: The container that holds it.

    Returns:
        The duration in seconds, ``0.0`` when neither reports one.
    """
    if stream.duration is not None and stream.time_base is not None:
        return float(stream.duration * stream.time_base)
    if container.duration is not None:
        return container.duration / av.time_base
    return 0.0
