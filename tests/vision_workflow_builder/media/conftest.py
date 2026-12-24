"""Fixtures that build tiny images and videos in a temporary folder."""

import wave
from collections.abc import Callable, Sequence
from fractions import Fraction
from pathlib import Path

import av
import pytest
from PIL import Image

VIDEO_SIZE = (64, 48)


def frame_image(index: int, size: tuple[int, int] = VIDEO_SIZE) -> Image.Image:
    """Build a frame whose content changes strongly with the index.

    Args:
        index: Frame number.
        size: Width and height.

    Returns:
        An RGB image with a bright block that moves with the index.
    """
    image = Image.new("RGB", size, (20, 20, 20))
    block = Image.new("RGB", (size[0] // 4, size[1]), (235, 235, 235))
    image.paste(block, ((index * 7) % (size[0] - size[0] // 4), 0))
    return image


def write_video(
    path: Path,
    frame_count: int = 20,
    fps: int = 10,
    codec: str = "libx264",
    still: bool = False,
    start_frame: int = 0,
    rotation: int = 0,
) -> Path:
    """Encode a short synthetic video.

    Args:
        path: Output file; the extension selects the container.
        frame_count: Number of frames.
        fps: Frames per second.
        codec: Encoder name.
        still: When true every frame is identical.
        start_frame: Presentation time of the first frame, in frames (simulates a stream that
            does not start at zero).
        rotation: Counter-clockwise display rotation in degrees stored as a display matrix; the
            frames themselves stay ``VIDEO_SIZE``.

    Returns:
        The written path.
    """
    with av.open(str(path), "w") as container:
        stream = container.add_stream(codec, rate=Fraction(fps))
        stream.codec_context.width, stream.codec_context.height = VIDEO_SIZE
        stream.codec_context.pix_fmt = "yuv420p"
        if rotation:
            stream.set_display_rotation(rotation)
        for index in range(frame_count):
            frame = av.VideoFrame.from_image(frame_image(0 if still else index))
            frame.pts = start_frame + index
            frame.time_base = Fraction(1, fps)
            for packet in stream.encode(frame):
                container.mux(packet)
        for packet in stream.encode():
            container.mux(packet)
    return path


@pytest.fixture
def make_video(tmp_path: Path) -> Callable[..., Path]:
    """Return a function that writes a synthetic ``.mp4`` into the test folder.

    Args:
        tmp_path: Temporary folder.

    Returns:
        A callable taking ``frame_count``, ``fps``, ``codec``, ``still`` and ``name``.
    """

    def build(name: str = "clip.mp4", **options: object) -> Path:
        return write_video(tmp_path / name, **options)  # type: ignore[arg-type]

    return build


@pytest.fixture
def audio_only_file(tmp_path: Path) -> Path:
    """Write a short WAV file, which has no video stream.

    Args:
        tmp_path: Temporary folder.

    Returns:
        Path of the WAV file.
    """
    path = tmp_path / "sound.wav"
    with wave.open(str(path), "wb") as sound:
        sound.setnchannels(1)
        sound.setsampwidth(2)
        sound.setframerate(8000)
        sound.writeframes(b"\x00\x00" * 800)
    return path


def write_image(
    path: Path, block_x: int = 0, size: tuple[int, int] = VIDEO_SIZE, orientation: int | None = None
) -> Path:
    """Write a small image whose content depends on ``block_x``.

    Blocks at nearby positions give near-identical perceptual hashes; far apart they differ clearly.

    Args:
        path: Output file; the extension selects the format.
        block_x: Left edge of the bright block.
        size: Width and height.
        orientation: EXIF orientation to store (JPEG only), or ``None``.

    Returns:
        The written path.
    """
    image = Image.new("RGB", size, (20, 20, 20))
    image.paste(Image.new("RGB", (size[0] // 4, size[1]), (235, 235, 235)), (block_x, 0))
    if orientation is None:
        image.save(path)
    else:
        exif = Image.Exif()
        exif[0x0112] = orientation
        image.save(path, exif=exif)
    return path


def make_photos(folder: Path, blocks: Sequence[int], *, extras: bool = False) -> Path:
    """Write one image per block position, optionally with files an import has to skip or descend into.

    Args:
        folder: Folder to fill (created).
        blocks: Block position of each image, in file-name order.
        extras: Also write ``notes.txt`` and ``deeper/far.png`` (block 8).

    Returns:
        The folder.
    """
    folder.mkdir(parents=True, exist_ok=True)
    for number, block in enumerate(blocks):
        write_image(folder / f"img{number:03d}.png", block)
    if extras:
        (folder / "notes.txt").write_text("not an image", encoding="utf-8")
        (folder / "deeper").mkdir()
        write_image(folder / "deeper" / "far.png", 8)
    return folder
