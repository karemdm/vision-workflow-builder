"""Item pictures for the web: the stored original and size-bounded JPEG thumbnails.

Items are content-addressed (the blob hash names the bytes), so a picture never changes for a given
hash and a thumbnail is generated once and kept under ``<cache>/<size>/ab/cd/<hash>.jpg``. Video
frames are stored as image blobs when the video is imported, so they are served the same way.
Callers pass item ids only; no client value ever becomes part of a path.
"""

import os
import uuid
from dataclasses import dataclass
from pathlib import Path

from PIL import Image, UnidentifiedImageError
from sqlalchemy.orm import Session

from vision_workflow_builder.core.paths import to_long_path
from vision_workflow_builder.storage.blobs import BlobStore
from vision_workflow_builder.storage.project_tables import Item
from vision_workflow_builder.tasks.errors import TaskError, TaskErrorCode
from vision_workflow_builder.workers.oriented_image import load_oriented

THUMBNAIL_SIZES = (128, 256, 512)
THUMBNAIL_QUALITY = 85
THUMBNAIL_MEDIA_TYPE = "image/jpeg"
MEDIA_TYPES = {
    "JPEG": "image/jpeg",
    "PNG": "image/png",
    "BMP": "image/bmp",
    "TIFF": "image/tiff",
    "WEBP": "image/webp",
}


@dataclass(frozen=True)
class ItemPicture:
    """A file to send for an item.

    Attributes:
        path: File to read.
        media_type: Content type of the file.
        etag: Strong entity tag, quoted, derived from the blob hash.
    """

    path: Path
    media_type: str
    etag: str


def find_blob_hash(session: Session, item_id: str) -> str:
    """Read the blob hash of an item.

    Args:
        session: Read session.
        item_id: Item identifier.

    Returns:
        The SHA-256 hex digest of the item's image.

    Raises:
        TaskError: With ``ITEM_NOT_FOUND`` when the item does not exist.
    """
    item = session.get(Item, item_id)
    if item is None:
        raise TaskError(TaskErrorCode.ITEM_NOT_FOUND, f"item {item_id} does not exist", {"item_id": item_id})
    return item.blob_hash


def sniff_media_type(path: Path) -> str:
    """Tell the content type of an image file from its bytes, never from its name.

    Args:
        path: Image file.

    Returns:
        The image content type.

    Raises:
        TaskError: With ``ITEM_IMAGE_UNREADABLE`` when the file is not a supported image.
    """
    try:
        with Image.open(path) as source:
            media_type = MEDIA_TYPES.get(source.format or "")
    except (OSError, UnidentifiedImageError) as error:
        raise unreadable(error) from error
    if media_type is None:
        raise unreadable(ValueError("unsupported image format"))
    return media_type


def unreadable(error: Exception) -> TaskError:
    """Build the error for an image that cannot be decoded.

    Args:
        error: What went wrong.

    Returns:
        The task error.
    """
    return TaskError(TaskErrorCode.ITEM_IMAGE_UNREADABLE, f"the image cannot be decoded: {error}")


def original_picture(blobs: BlobStore, blob_hash: str) -> ItemPicture:
    """Describe the stored original of an item.

    Args:
        blobs: Blob store.
        blob_hash: Hash of the item's image.

    Returns:
        The blob file, its content type and its tag.

    Raises:
        TaskError: With ``ITEM_IMAGE_MISSING`` when the blob file is gone, or
            ``ITEM_IMAGE_UNREADABLE`` when it is not an image.
    """
    if not blobs.exists(blob_hash):
        raise TaskError(
            TaskErrorCode.ITEM_IMAGE_MISSING, "the image file is missing", {"blob_hash": blob_hash}
        )
    path = Path(to_long_path(blobs.path_for(blob_hash)))
    return ItemPicture(path, sniff_media_type(path), f'"{blob_hash}"')


def thumbnail_path(cache_dir: Path, blob_hash: str, size: int) -> Path:
    """Return where the thumbnail of a blob is cached.

    Args:
        cache_dir: Folder of the thumbnail cache.
        blob_hash: Validated SHA-256 hex digest.
        size: Longest side in pixels.

    Returns:
        ``<cache>/<size>/ab/cd/<hash>.jpg`` (the file may not exist).
    """
    return cache_dir / str(size) / blob_hash[:2] / blob_hash[2:4] / f"{blob_hash}.jpg"


def render_thumbnail(source: Path, target: Path, size: int) -> None:
    """Write a JPEG thumbnail of an image, EXIF orientation applied, atomically.

    Args:
        source: Image file.
        target: Thumbnail file to create.
        size: Longest side in pixels; small images are not enlarged.

    Raises:
        TaskError: With ``ITEM_IMAGE_UNREADABLE`` when the image cannot be decoded.
    """
    try:
        image = load_oriented(source)
    except (OSError, UnidentifiedImageError, Image.DecompressionBombError) as error:
        raise unreadable(error) from error
    image.thumbnail((size, size), Image.Resampling.LANCZOS)
    if image.mode in ("RGBA", "LA", "P"):
        flat = Image.new("RGB", image.size, (255, 255, 255))
        rgba = image.convert("RGBA")
        flat.paste(rgba, mask=rgba.getchannel("A"))
        image = flat
    else:
        image = image.convert("RGB")
    target_file = Path(to_long_path(target))
    target_file.parent.mkdir(parents=True, exist_ok=True)
    temp = target_file.with_name(f"{uuid.uuid4().hex}.tmp")
    try:
        image.save(temp, format="JPEG", quality=THUMBNAIL_QUALITY)
        os.replace(temp, target_file)
    finally:
        temp.unlink(missing_ok=True)


def thumbnail_picture(blobs: BlobStore, cache_dir: Path, blob_hash: str, size: int) -> ItemPicture:
    """Describe the thumbnail of an item, generating it on first use.

    Args:
        blobs: Blob store.
        cache_dir: Folder of the thumbnail cache.
        blob_hash: Hash of the item's image.
        size: Longest side in pixels; one of ``THUMBNAIL_SIZES``.

    Returns:
        The cached JPEG, its content type and its tag.

    Raises:
        TaskError: With ``ITEM_IMAGE_MISSING`` when the blob file is gone, or
            ``ITEM_IMAGE_UNREADABLE`` when it cannot be decoded.
    """
    target = thumbnail_path(cache_dir, blob_hash, size)
    if not Path(to_long_path(target)).is_file():
        if not blobs.exists(blob_hash):
            raise TaskError(
                TaskErrorCode.ITEM_IMAGE_MISSING, "the image file is missing", {"blob_hash": blob_hash}
            )
        render_thumbnail(Path(to_long_path(blobs.path_for(blob_hash))), target, size)
    return ItemPicture(Path(to_long_path(target)), THUMBNAIL_MEDIA_TYPE, f'"{blob_hash}-{size}"')


def etag_matches(header: str | None, etag: str) -> bool:
    """Tell whether an ``If-None-Match`` header matches an entity tag (weak comparison).

    Args:
        header: Header value, or ``None``.
        etag: Quoted entity tag of the picture.

    Returns:
        ``True`` when the client already has this picture.
    """
    if header is None:
        return False
    candidates = [part.strip().removeprefix("W/") for part in header.split(",")]
    return "*" in candidates or etag in candidates
