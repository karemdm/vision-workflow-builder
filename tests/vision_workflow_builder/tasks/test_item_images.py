"""Tests for vision_workflow_builder.tasks.item_images."""

import io
from pathlib import Path

import pytest
from PIL import Image

from vision_workflow_builder.storage.blobs import BlobStore
from vision_workflow_builder.tasks.errors import TaskError
from vision_workflow_builder.tasks.item_images import (
    etag_matches,
    original_picture,
    render_thumbnail,
    sniff_media_type,
    thumbnail_path,
    thumbnail_picture,
)

EXIF_ORIENTATION = 0x0112


def png_bytes(size: tuple[int, int] = (600, 300), mode: str = "RGB") -> bytes:
    """Encode a small PNG.

    Args:
        size: Width and height.
        mode: Pillow mode.

    Returns:
        The PNG bytes.
    """
    buffer = io.BytesIO()
    Image.new(mode, size, (200, 30, 30, 128) if mode == "RGBA" else (200, 30, 30)).save(buffer, "PNG")
    return buffer.getvalue()


def jpeg_with_orientation(orientation: int) -> bytes:
    """Encode a 400x200 JPEG carrying an EXIF orientation.

    Args:
        orientation: EXIF orientation value.

    Returns:
        The JPEG bytes.
    """
    exif = Image.Exif()
    exif[EXIF_ORIENTATION] = orientation
    buffer = io.BytesIO()
    Image.new("RGB", (400, 200), (10, 120, 10)).save(buffer, "JPEG", exif=exif)
    return buffer.getvalue()


@pytest.fixture
def blobs(tmp_path: Path) -> BlobStore:
    """Create a blob store.

    Args:
        tmp_path: Temporary folder.

    Returns:
        The store.
    """
    return BlobStore(tmp_path / "blobs")


def test_original_is_the_blob_with_a_sniffed_type_and_a_hash_tag(blobs: BlobStore) -> None:
    """The original keeps its bytes' type regardless of any name and is tagged by the hash."""
    digest = blobs.put(png_bytes())
    picture = original_picture(blobs, digest)
    assert (picture.media_type, picture.etag) == ("image/png", f'"{digest}"')
    assert picture.path.read_bytes() == png_bytes()


def test_missing_and_non_image_blobs_are_refused(blobs: BlobStore) -> None:
    """A blob that is gone or is not an image gives a coded error."""
    with pytest.raises(TaskError) as gone:
        original_picture(blobs, "a" * 64)
    assert gone.value.code == "item_image_missing"
    digest = blobs.put(b"not an image")
    with pytest.raises(TaskError) as bad:
        original_picture(blobs, digest)
    assert bad.value.code == "item_image_unreadable"
    with pytest.raises(TaskError) as thumb:
        thumbnail_picture(blobs, blobs_cache(blobs), digest, 128)
    assert thumb.value.code == "item_image_unreadable"
    with pytest.raises(TaskError) as absent:
        thumbnail_picture(blobs, blobs_cache(blobs), "b" * 64, 128)
    assert absent.value.code == "item_image_missing"


def blobs_cache(blobs: BlobStore) -> Path:
    """Give a cache folder next to a store.

    Args:
        blobs: The store.

    Returns:
        A folder path (not created).
    """
    return blobs.path_for("0" * 64).parents[3] / "cache"


def test_unsupported_format_is_unreadable(tmp_path: Path) -> None:
    """A decodable image of an unserved format (GIF) is refused rather than sent with a guess."""
    path = tmp_path / "x.gif"
    Image.new("P", (2, 2)).save(path, "GIF")
    with pytest.raises(TaskError):
        sniff_media_type(path)


def test_thumbnail_is_bounded_cached_and_reused(blobs: BlobStore) -> None:
    """The thumbnail fits the size, is written once and the second call reuses the file."""
    digest = blobs.put(png_bytes((600, 300)))
    cache = blobs_cache(blobs)
    first = thumbnail_picture(blobs, cache, digest, 256)
    assert first.path == thumbnail_path(cache, digest, 256) and first.etag == f'"{digest}-256"'
    with Image.open(first.path) as image:
        assert image.size == (256, 128) and image.format == "JPEG"
    stamp = first.path.stat().st_mtime_ns
    assert thumbnail_picture(blobs, cache, digest, 256).path.stat().st_mtime_ns == stamp
    assert not list(first.path.parent.glob("*.tmp"))


def test_small_images_are_not_enlarged_and_alpha_is_flattened(tmp_path: Path) -> None:
    """A small RGBA image keeps its size and becomes an opaque JPEG over white."""
    source = tmp_path / "a.png"
    source.write_bytes(png_bytes((40, 20), "RGBA"))
    target = tmp_path / "out" / "t.jpg"
    render_thumbnail(source, target, 128)
    with Image.open(target) as image:
        assert image.size == (40, 20) and image.mode == "RGB"


def test_thumbnail_honours_exif_orientation(tmp_path: Path) -> None:
    """A landscape file rotated by EXIF yields a portrait thumbnail."""
    source = tmp_path / "p.jpg"
    source.write_bytes(jpeg_with_orientation(6))
    target = tmp_path / "t.jpg"
    render_thumbnail(source, target, 128)
    with Image.open(target) as image:
        assert image.size == (64, 128)


@pytest.mark.parametrize(
    ("header", "expected"),
    [
        (None, False),
        ('"abc"', True),
        ('W/"abc"', True),
        ('"x", "abc"', True),
        ("*", True),
        ('"other"', False),
    ],
)
def test_etag_matching(header: str | None, expected: bool) -> None:
    """If-None-Match matches a single tag, a weak tag, a list and the wildcard."""
    assert etag_matches(header, '"abc"') is expected
