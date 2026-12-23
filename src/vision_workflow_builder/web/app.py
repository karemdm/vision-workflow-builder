"""FastAPI application factory and exception handlers."""

import logging
from collections.abc import AsyncIterator, Sequence
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import APIRouter, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from vision_workflow_builder.core.config import Settings, load_settings
from vision_workflow_builder.core.errors import INTERNAL_ERROR, AppError, status_for
from vision_workflow_builder.core.version import resolve_version
from vision_workflow_builder.web import events, static
from vision_workflow_builder.web.api import system
from vision_workflow_builder.web.broker import EventBroker
from vision_workflow_builder.web.guard import HostOriginGuard

LOGGER = logging.getLogger(__name__)
HTTP_STATUS_CODES: dict[int, str] = {
    400: "bad_request",
    401: "unauthorized",
    403: "forbidden",
    404: "not_found",
    405: "method_not_allowed",
}


def error_response(code: str, detail: str, params: dict[str, Any] | None = None) -> JSONResponse:
    """Build the error envelope response.

    Args:
        code: Error code; the status comes from the code table.
        detail: English description.
        params: Values for the translated message.

    Returns:
        A JSON response ``{code, detail, params}``.
    """
    body = {"code": code, "detail": detail, "params": params or {}}
    return JSONResponse(body, status_code=status_for(code))


async def handle_app_error(request: Request, exc: Exception) -> JSONResponse:
    """Convert an ``AppError`` into the error envelope.

    Args:
        request: Current request.
        exc: The raised ``AppError``.

    Returns:
        The error response.
    """
    error = exc if isinstance(exc, AppError) else AppError(INTERNAL_ERROR)
    return error_response(error.code, error.detail, error.params)


async def handle_validation_error(request: Request, exc: Exception) -> JSONResponse:
    """Convert request validation failures (including unknown fields) into the envelope.

    Args:
        request: Current request.
        exc: The ``RequestValidationError``.

    Returns:
        A 422 response listing location, message and type of each problem.
    """
    problems = exc.errors() if isinstance(exc, RequestValidationError) else []
    errors = [
        {"loc": list(item["loc"]), "msg": str(item["msg"]), "type": str(item["type"])} for item in problems
    ]
    return error_response("validation_error", "The request is not valid", {"errors": errors})


async def handle_http_exception(request: Request, exc: Exception) -> JSONResponse:
    """Convert framework HTTP errors (404, 405, ...) into the envelope.

    Args:
        request: Current request.
        exc: The Starlette ``HTTPException``.

    Returns:
        The error response with the original status.
    """
    status = exc.status_code if isinstance(exc, StarletteHTTPException) else 500
    detail = str(exc.detail) if isinstance(exc, StarletteHTTPException) else INTERNAL_ERROR
    code = HTTP_STATUS_CODES.get(status, "http_error")
    body = {"code": code, "detail": detail, "params": {}}
    return JSONResponse(body, status_code=status)


async def handle_unexpected_error(request: Request, exc: Exception) -> JSONResponse:
    """Log an unexpected exception and answer 500 without leaking internals.

    Args:
        request: Current request.
        exc: The exception.

    Returns:
        A 500 response with code ``internal_error``.
    """
    LOGGER.error("Unhandled error on %s", request.url.path, exc_info=exc)
    return error_response(INTERNAL_ERROR, "Unexpected server error")


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    """Close the event broker on shutdown so open streams end.

    Args:
        app: The application.

    Yields:
        Control to the running application.
    """
    yield
    app.state.events.close()


def create_app(
    settings: Settings | None = None,
    static_dir: Path | None = None,
    extra_routers: Sequence[APIRouter] = (),
) -> FastAPI:
    """Create the application.

    Args:
        settings: Settings; ``None`` loads them from the environment.
        static_dir: Folder with the built frontend; ``None`` uses ``web/static/app``.
        extra_routers: Routers added before the frontend catch-all (used by domain layers and tests).

    Returns:
        The configured FastAPI application.
    """
    active = settings or load_settings()
    app = FastAPI(title="Vision Workflow Builder", version=resolve_version(), lifespan=lifespan)
    app.state.settings = active
    app.state.events = EventBroker()
    app.state.static_dir = static_dir or static.DEFAULT_STATIC_DIR
    app.add_middleware(HostOriginGuard, allowed_hosts=active.effective_allowed_hosts)
    app.add_exception_handler(AppError, handle_app_error)
    app.add_exception_handler(RequestValidationError, handle_validation_error)
    app.add_exception_handler(StarletteHTTPException, handle_http_exception)
    app.add_exception_handler(Exception, handle_unexpected_error)
    app.include_router(system.router)
    app.include_router(events.router)
    for extra in extra_routers:
        app.include_router(extra)
    app.include_router(static.router)
    provider = active.cloud_sync_provider()
    if provider:
        LOGGER.warning("Workspace %s is inside %s; SQLite may break there", active.workspace_dir, provider)
    return app
