"""Host and Origin allowlist middleware (protects the local server from DNS rebinding and CSRF).

The Origin must match the app's own origin or the Vite dev origin exactly, port included.
"""

from collections.abc import Collection
from urllib.parse import urlsplit

from starlette.datastructures import Headers
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send
from starlette.websockets import WebSocketClose

from vision_workflow_builder.core.errors import status_for

GUARDED_SCOPES = frozenset({"http", "websocket"})


def hostname_of_host_header(value: str) -> str:
    """Extract the lower-case host name from a ``Host`` header (port removed, IPv6 unbracketed).

    Args:
        value: Header value such as ``localhost:8765`` or ``[::1]:8765``.

    Returns:
        The host name.
    """
    if value.startswith("["):
        return value[1:].split("]", 1)[0].lower()
    return value.rsplit(":", 1)[0].lower() if value.count(":") == 1 else value.lower()


DEFAULT_PORTS = {"http": 80, "https": 443}
WEBSOCKET_POLICY_VIOLATION = 1008


def normalise_origin(value: str) -> str:
    """Normalise an ``Origin`` header to ``scheme://host:port`` (default ports made explicit).

    Args:
        value: Header value such as ``http://localhost:5173``.

    Returns:
        The normalised origin, empty when it is opaque (``null``) or malformed.
    """
    try:
        parts = urlsplit(value)
        port = parts.port
    except ValueError:
        return ""
    host = (parts.hostname or "").lower()
    if not host or parts.scheme not in DEFAULT_PORTS:
        return ""
    port = port or DEFAULT_PORTS[parts.scheme]
    return f"{parts.scheme}://[{host}]:{port}" if ":" in host else f"{parts.scheme}://{host}:{port}"


def rejection_code(
    headers: Headers, allowed_hosts: Collection[str], allowed_origins: Collection[str]
) -> str | None:
    """Decide whether a request must be rejected.

    Args:
        headers: Request headers.
        allowed_hosts: Accepted host names.
        allowed_origins: Accepted origins (scheme, host and port).

    Returns:
        ``host_not_allowed``, ``origin_not_allowed`` or ``None`` when the request may proceed.
    """
    if hostname_of_host_header(headers.get("host", "")) not in allowed_hosts:
        return "host_not_allowed"
    origin = headers.get("origin")
    if origin is not None and normalise_origin(origin) not in allowed_origins:
        return "origin_not_allowed"
    return None


class HostOriginGuard:
    """ASGI middleware answering 403 when the Host or Origin header is not allowed."""

    def __init__(
        self, app: ASGIApp, allowed_hosts: Collection[str], allowed_origins: Collection[str]
    ) -> None:
        """Create the middleware.

        Args:
            app: Wrapped ASGI application.
            allowed_hosts: Accepted host names (lower case, without port).
            allowed_origins: Accepted origins in ``scheme://host:port`` form.
        """
        self.app = app
        self.allowed_hosts = frozenset(allowed_hosts)
        self.allowed_origins = frozenset(allowed_origins)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        """Reject disallowed requests, forward the others.

        Args:
            scope: ASGI scope.
            receive: ASGI receive callable.
            send: ASGI send callable.
        """
        if scope["type"] not in GUARDED_SCOPES:
            await self.app(scope, receive, send)
            return
        code = rejection_code(Headers(scope=scope), self.allowed_hosts, self.allowed_origins)
        if code is None:
            await self.app(scope, receive, send)
            return
        if scope["type"] == "websocket":
            await WebSocketClose(code=WEBSOCKET_POLICY_VIOLATION, reason=code)(scope, receive, send)
            return
        body = {"code": code, "detail": "Request refused by the host/origin guard", "params": {}}
        response = JSONResponse(body, status_code=status_for(code))
        await response(scope, receive, send)
