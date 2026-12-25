"""Photo files for worker tests."""

from pathlib import Path

from PIL import Image

EXIF_ORIENTATION_TAG = 0x0112


def write_oriented_jpeg(path: Path, size: tuple[int, int], orientation: int) -> Path:
    """Write a JPEG whose EXIF orientation tag is set.

    Args:
        path: Output file.
        size: Raw ``(width, height)`` of the stored pixels.
        orientation: EXIF orientation value.

    Returns:
        The written path.
    """
    exif = Image.Exif()
    exif[EXIF_ORIENTATION_TAG] = orientation
    Image.new("RGB", size, (40, 80, 120)).save(path, exif=exif)
    return path
