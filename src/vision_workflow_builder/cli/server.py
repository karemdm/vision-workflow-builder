"""Run uvicorn so that Ctrl+C ends live event streams at once and a busy port gets a clear message."""

import errno
import socket
import sys
from types import FrameType
from typing import Any

import uvicorn
from fastapi import FastAPI

from vision_workflow_builder.web.broker import EventBroker

WINDOWS_ADDRESS_IN_USE = 10048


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

    def __init__(self, config: uvicorn.Config, events: EventBroker) -> None:
        """Create the server.

        Args:
            config: uvicorn configuration.
            events: Broker whose streams must end on shutdown.
        """
        super().__init__(config)
        self._events = events

    def handle_exit(self, sig: int, frame: FrameType | None) -> None:
        """Close the broker, then let uvicorn start its shutdown.

        Args:
            sig: Signal received.
            frame: Current stack frame.
        """
        self._events.close()
        super().handle_exit(sig, frame)


def run_server(app: FastAPI, **options: Any) -> None:  # noqa: ANN401
    """Serve ``app`` until the process is asked to stop.

    Args:
        app: Application built by ``create_app``; its event broker closes on shutdown.
        **options: ``uvicorn.Config`` options such as host, port and log level.
    """
    config = uvicorn.Config(app, **options)
    StreamClosingServer(config, app.state.events).run()
