"""Item picture endpoint: the stored original or a cached thumbnail, shared by every page that shows items."""

from typing import Annotated

from fastapi import APIRouter, Depends, Header, Query, Response
from fastapi.responses import FileResponse

from vision_workflow_builder.core.config import Settings
from vision_workflow_builder.core.errors import AppError
from vision_workflow_builder.storage.blobs import BlobStore
from vision_workflow_builder.tasks.item_images import (
    THUMBNAIL_SIZES,
    ItemPicture,
    etag_matches,
    find_blob_hash,
    original_picture,
    thumbnail_picture,
)
from vision_workflow_builder.web.database import WorkspaceDatabase
from vision_workflow_builder.web.dependencies import get_blob_store, get_database, get_settings

THUMBNAIL_CACHE_DIR = "cache/thumbnails"
IMMUTABLE = "private, max-age=31536000, immutable"

router = APIRouter(prefix="/api/v1", tags=["items"])
Database = Annotated[WorkspaceDatabase, Depends(get_database)]


def picture_for(
    database: WorkspaceDatabase, blobs: BlobStore, settings: Settings, item_id: str, size: int | None
) -> ItemPicture:
    """Resolve the file to send for an item.

    Args:
        database: Workspace database.
        blobs: Blob store.
        settings: Application settings (the workspace folder holds the thumbnail cache).
        item_id: Item identifier.
        size: Thumbnail size, or ``None`` for the original.

    Returns:
        The picture to send.

    Raises:
        AppError: With ``validation_error`` when ``size`` is not one of the allowed sizes.
    """
    if size is not None and size not in THUMBNAIL_SIZES:
        raise AppError(
            "validation_error",
            {"field": "size", "allowed": list(THUMBNAIL_SIZES)},
            "size is not an allowed size",
        )
    blob_hash = database.read(lambda session: find_blob_hash(session, item_id))
    if size is None:
        return original_picture(blobs, blob_hash)
    return thumbnail_picture(blobs, settings.workspace_dir / THUMBNAIL_CACHE_DIR, blob_hash, size)


@router.get("/items/{item_id}/image", response_model=None)
def get_item_image(
    item_id: str,
    database: Database,
    blobs: Annotated[BlobStore, Depends(get_blob_store)],
    settings: Annotated[Settings, Depends(get_settings)],
    size: Annotated[int | None, Query()] = None,
    if_none_match: Annotated[str | None, Header()] = None,
) -> Response:
    """Send the picture of an item (an image file or a stored video frame).

    Args:
        item_id: Identifier of the item.
        database: Workspace database.
        blobs: Blob store.
        settings: Application settings.
        size: Longest side of a JPEG thumbnail; omitted for the original bytes.
        if_none_match: Entity tag the client already holds.

    Returns:
        The file with its content type, an ``ETag`` from the blob hash and an immutable
        ``Cache-Control``; ``304`` without a body when the client already has it.
    """
    picture = picture_for(database, blobs, settings, item_id, size)
    headers = {
        "ETag": picture.etag,
        "Cache-Control": IMMUTABLE,
        "X-Content-Type-Options": "nosniff",
    }
    if etag_matches(if_none_match, picture.etag):
        return Response(status_code=304, headers=headers)
    return FileResponse(picture.path, media_type=picture.media_type, headers=headers)
