"""Tests for vision_workflow_builder.cli.server."""

import asyncio
import errno
import signal
import socket
import threading
import webbrowser
from typing import Any

import pytest
import uvicorn

from vision_workflow_builder.cli.server import StreamClosingServer, browser_url, port_in_use, run_server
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
    RUNS.append(
        {
            "port": self.config.port,
            "access_log": self.config.access_log,
            "events": self._events,
            "url": self._open_url,
        }
    )


RUNS: list[dict[str, Any]] = []
OPENED: list[str] = []


class InlineThread:
    """Stand in for ``threading.Thread`` that runs its target when started."""

    def __init__(self, target: Any, args: tuple[Any, ...], daemon: bool) -> None:
        """Keep the target and its arguments."""
        self._call = (target, args)

    def start(self) -> None:
        """Run the target now."""
        target, args = self._call
        target(*args)


async def start_listening(self: uvicorn.Server, sockets: Any = None) -> None:
    """Stand in for ``uvicorn.Server.startup`` that succeeds without binding."""
    self.started = True


async def fail_to_listen(self: uvicorn.Server, sockets: Any = None) -> None:
    """Stand in for ``uvicorn.Server.startup`` when binding failed."""
    self.started = False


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
    run_server(app, open_url="http://127.0.0.1:9300", port=9300, access_log=False)
    expected = {"port": 9300, "access_log": False, "events": app.state.events, "url": "http://127.0.0.1:9300"}
    assert [expected] == RUNS


def interrupt_run(self: StreamClosingServer) -> None:
    """Stand in for ``uvicorn.Server.run`` re-raising Ctrl+C after its graceful shutdown."""
    raise KeyboardInterrupt


def test_run_server_ends_quietly_after_ctrl_c(monkeypatch: pytest.MonkeyPatch) -> None:
    """The Ctrl+C uvicorn raises again after shutting down does not escape ``run_server``."""
    monkeypatch.setattr(StreamClosingServer, "run", interrupt_run)
    assert run_server(create_app(), port=9301) is None


@pytest.mark.parametrize(
    ("host", "url"),
    [
        ("127.0.0.1", "http://127.0.0.1:8765"),
        ("0.0.0.0", "http://127.0.0.1:8765"),
        ("::", "http://127.0.0.1:8765"),
        ("::1", "http://[::1]:8765"),
        ("lab-pc", "http://lab-pc:8765"),
    ],
)
def test_browser_url_opens_wildcard_binds_through_loopback(host: str, url: str) -> None:
    """A wildcard bind is opened on the loopback address and IPv6 hosts get brackets."""
    assert browser_url(host, 8765) == url


@pytest.mark.parametrize(
    ("listen", "open_url", "expected"),
    [
        (start_listening, "http://127.0.0.1:8765", ["http://127.0.0.1:8765"]),
        (start_listening, None, []),
        (fail_to_listen, "http://127.0.0.1:8765", []),
    ],
)
def test_startup_opens_the_browser_only_once_listening(
    monkeypatch: pytest.MonkeyPatch, listen: Any, open_url: str | None, expected: list[str]
) -> None:
    """The browser opens after a successful start when asked, never when the bind failed."""
    OPENED.clear()
    monkeypatch.setattr(uvicorn.Server, "startup", listen)
    monkeypatch.setattr(threading, "Thread", InlineThread)
    monkeypatch.setattr(webbrowser, "open", OPENED.append)
    app = create_app()
    server = StreamClosingServer(uvicorn.Config(app), app.state.events, open_url)
    asyncio.run(server.startup())
    assert expected == OPENED
