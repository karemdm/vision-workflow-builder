"""Tests for vision_workflow_builder.cli.server."""

import asyncio
import errno
import signal
import socket
from typing import Any

import pytest
import uvicorn

from vision_workflow_builder.cli.server import StreamClosingServer, port_in_use, run_server
from vision_workflow_builder.web.app import create_app
from vision_workflow_builder.web.broker import EventBroker
from vision_workflow_builder.web.events import stream_events


def refuse_bind(self: socket.socket, address: Any) -> None:
    """Stand in for ``socket.bind`` and fail with an error other than "address in use"."""
    raise OSError(errno.EADDRNOTAVAIL, "cannot assign requested address")


async def drain(events: EventBroker) -> list[str]:
    """Collect every frame of a fresh event stream until it ends."""
    return [frame async for frame in stream_events(events, None, poll=0.01)]


def record_run(self: StreamClosingServer) -> None:
    """Stand in for ``uvicorn.Server.run`` and keep what the server was built with."""
    RUNS.append({"port": self.config.port, "access_log": self.config.access_log, "events": self._events})


RUNS: list[dict[str, Any]] = []


def test_port_in_use_sees_a_listening_socket() -> None:
    """A port another socket listens on is reported busy; once released it is free again."""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as listener:
        listener.bind(("127.0.0.1", 0))
        listener.listen()
        port = listener.getsockname()[1]
        assert port_in_use("127.0.0.1", port) is True
    assert port_in_use("127.0.0.1", port) is False


def test_port_in_use_raises_other_errors(monkeypatch: pytest.MonkeyPatch) -> None:
    """Errors other than "address in use" (such as a bad interface) are not hidden."""
    monkeypatch.setattr(socket.socket, "bind", refuse_bind)
    with pytest.raises(OSError, match="cannot assign"):
        port_in_use("127.0.0.1", 8765)


def test_handle_exit_ends_open_event_streams() -> None:
    """Starting shutdown closes the broker, so an open stream finishes instead of blocking it."""
    app = create_app()
    server = StreamClosingServer(uvicorn.Config(app), app.state.events)

    server.handle_exit(signal.SIGINT, None)
    assert app.state.events.closed is True
    assert server.should_exit is True
    assert asyncio.run(asyncio.wait_for(drain(app.state.events), timeout=5)) == []


def test_run_server_passes_options_to_uvicorn(monkeypatch: pytest.MonkeyPatch) -> None:
    """``run_server`` builds the uvicorn config from the options and runs the closing server."""
    RUNS.clear()
    monkeypatch.setattr(StreamClosingServer, "run", record_run)
    app = create_app()
    run_server(app, port=9300, access_log=False)
    assert [{"port": 9300, "access_log": False, "events": app.state.events}] == RUNS
