"""Tests for vision_workflow_builder.workers.oriented_image."""

from pathlib import Path

import pytest
from PIL import Image
from tests.fixtures.workers.photos import write_oriented_jpeg

from vision_workflow_builder.workers.oriented_image import load_oriented, oriented_size


@pytest.mark.parametrize(
    ("orientation", "expected"), [(1, (200, 100)), (3, (200, 100)), (6, (100, 200)), (8, (100, 200))]
)
def test_pixels_and_size_follow_the_exif_orientation(
    tmp_path: Path, orientation: int, expected: tuple[int, int]
) -> None:
    """Quarter turns swap the size; both helpers agree."""
    path = write_oriented_jpeg(tmp_path / "a.jpg", (200, 100), orientation)
    assert load_oriented(path).size == expected == oriented_size(path)


def test_an_image_without_exif_is_returned_as_a_loaded_copy(tmp_path: Path) -> None:
    """Nothing to rotate: the pixels are read as they are and the file is not kept open."""
    path = tmp_path / "a.png"
    Image.new("RGB", (30, 20), (1, 2, 3)).save(path)
    image = load_oriented(path)
    path.unlink()
    assert image.size == (30, 20) and image.getpixel((0, 0)) == (1, 2, 3)
