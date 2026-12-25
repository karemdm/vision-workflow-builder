"""One convention for reading item images in the workers: EXIF orientation applied.

``media.probe`` and the import scan report the oriented size (a phone photo with orientation 6 is
portrait), so everything a worker does with pixels (Detect input, the size of the source image
value, the report overlay) must read the same oriented pixels. This module is the only place the
workers open an item image.
"""

from pathlib import Path

from PIL import Image, ImageOps

from vision_workflow_builder.media.probe import EXIF_ORIENTATION_TAG, TRANSPOSED_ORIENTATIONS


def load_oriented(path: str | Path) -> Image.Image:
    """Read an image file with its EXIF orientation applied.

    Args:
        path: Image file.

    Returns:
        The loaded, oriented image (independent of the file, nothing stays open).

    Raises:
        OSError: When the file cannot be opened or decoded.
    """
    with Image.open(path) as source:
        source.load()
        oriented = ImageOps.exif_transpose(source)
        return oriented if oriented is not source else source.copy()


def oriented_size(path: str | Path) -> tuple[int, int]:
    """Read the oriented ``(width, height)`` of an image file without decoding its pixels.

    Args:
        path: Image file.

    Returns:
        The size after EXIF orientation, as ``media.probe`` reports it.

    Raises:
        OSError: When the file cannot be opened.
    """
    with Image.open(path) as source:
        width, height = source.size
        if source.getexif().get(EXIF_ORIENTATION_TAG) in TRANSPOSED_ORIENTATIONS:
            width, height = height, width
    return width, height
