"""Serve the built frontend with a single-page-application fallback."""

from pathlib import Path

from fastapi import APIRouter, Request
from fastapi.responses import FileResponse

from vision_workflow_builder.core.errors import AppError
from vision_workflow_builder.core.paths import safe_join

DEFAULT_STATIC_DIR = Path(__file__).resolve().parent / "static" / "app"
INDEX_FILE = "index.html"
API_PREFIX = "api"
ASSET_PREFIX = "assets"

router = APIRouter()


def resolve_static_file(root: Path, request_path: str) -> Path:
    """Choose the file that answers a frontend request.

    Args:
        root: Folder with the built frontend.
        request_path: URL path without the leading slash.

    Returns:
        The requested file when it exists, otherwise ``index.html`` (SPA fallback).

    Raises:
        AppError: ``frontend_not_built`` when there is no ``index.html``; ``not_found`` for an
            API path or a missing file under the build's asset folder.
    """
    first = request_path.split("/", 1)[0]
    if first == API_PREFIX:
        raise AppError("not_found", {"path": request_path}, "Unknown API route")
    index = root / INDEX_FILE
    if not index.is_file():
        raise AppError(
            "frontend_not_built",
            detail="The web interface is not built. Build the frontend or use the API under /api/v1.",
        )
    try:
        candidate = safe_join(root, request_path) if request_path else index
    except AppError:
        return index
    if candidate.is_file():
        return candidate
    if first == ASSET_PREFIX:
        raise AppError("not_found", {"path": request_path}, "File not found")
    return index


@router.get("/{request_path:path}", include_in_schema=False)
async def serve_frontend(request_path: str, request: Request) -> FileResponse:
    """Serve a frontend file or the single-page application shell.

    Args:
        request_path: URL path without the leading slash.
        request: Current request.

    Returns:
        The file response.
    """
    root: Path = request.app.state.static_dir
    return FileResponse(resolve_static_file(root, request_path))
