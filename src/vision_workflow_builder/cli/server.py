"""Run uvicorn: open the browser once ready, end live event streams at once on Ctrl+C, report a busy port.

Opening the browser is adapted from karemdm/continuous-learning (Apache-2.0); here it waits for the
server to listen instead of a fixed delay.
"""

import errno
import socket
import sys
import threading
import webbrowser
from types import FrameType
from typing import Any

import uvicorn
from fastapi import FastAPI

from vision_workflow_builder.web.broker import EventBroker

WINDOWS_ADDRESS_IN_USE = 10048
WILDCARD_HOSTS = frozenset({"0.0.0.0", "::", ""})  # noqa: S104 - recognised, never bound here


def browser_url(host: str, port: int) -> str:
    """Return the address a local browser should open for a server bound to ``host:port``.

    Args:
        host: Bound interface; a wildcard bind is opened through the loopback address.
        port: TCP port.

    Returns:
        The ``http://`` URL.
    """
    if host in WILDCARD_HOSTS:
        host = "127.0.0.1"
    if ":" in host:
        host = f"[{host}]"
    return f"http://{host}:{port}"


def port_in_use(host: str, port: int) -> bool:
    """Tell whether another program already listens on ``host:port``.

    Binds the same way uvicorn does (``SO_REUSEADDR`` outside Windows, where it would let two
    servers share the port) and releases the socket right away.

    Args:
        host: Interface to check.
        port: TCP port to check.

    Returns:
        ``True`` when the address is taken.
    """
    family = socket.AF_INET6 if ":" in host else socket.AF_INET
    with socket.socket(family, socket.SOCK_STREAM) as probe:
        if sys.platform != "win32":
            probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            probe.bind((host, port))
        except OSError as error:
            if error.errno == errno.EADDRINUSE or getattr(error, "winerror", None) == WINDOWS_ADDRESS_IN_USE:
                return True
            raise
    return False


class StreamClosingServer(uvicorn.Server):
    """A uvicorn server that closes the event broker as soon as shutdown starts.

    Open ``/api/v1/events`` streams end when the broker closes. Without this, uvicorn waits for
    them during the graceful shutdown, gives up after the timeout and logs a cancelled task.
    """

    def __init__(self, config: uvicorn.Config, events: EventBroker, open_url: str | None = None) -> None:
        """Create the server.

        Args:
            config: uvicorn configuration.
            events: Broker whose streams must end on shutdown.
            open_url: Address to open in the default browser once the server listens; ``None`` skips it.
        """
        super().__init__(config)
        self._events = events
        self._open_url = open_url

    async def startup(self, sockets: list[socket.socket] | None = None) -> None:
        """Start listening, then open the browser if asked and the start succeeded.

        Args:
            sockets: Pre-bound sockets, as uvicorn passes them.
        """
        await super().startup(sockets)
        if self.started and self._open_url is not None:
            threading.Thread(target=webbrowser.open, args=(self._open_url,), daemon=True).start()

    def handle_exit(self, sig: int, frame: FrameType | None) -> None:
        """Close the broker, then let uvicorn start its shutdown.

        Args:
            sig: Signal received.
            frame: Current stack frame.
        """
        self._events.close()
        super().handle_exit(sig, frame)


def run_server(app: FastAPI, open_url: str | None = None, **options: Any) -> None:  # noqa: ANN401
    """Serve ``app`` until the process is asked to stop.

    Args:
        app: Application built by ``create_app``; its event broker closes on shutdown.
        open_url: Address to open in the browser once the server listens; ``None`` skips it.
        **options: ``uvicorn.Config`` options such as host, port and log level.
    """
    config = uvicorn.Config(app, **options)
    try:
        StreamClosingServer(config, app.state.events, open_url).run()
    except KeyboardInterrupt:
        # uvicorn raises the captured Ctrl+C again after its graceful shutdown; the
        # server has already stopped cleanly, so end quietly instead of a traceback.
        return
