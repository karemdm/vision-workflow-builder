"""Tests for vision_workflow_builder.workers.parent_watch."""

import os
import subprocess
import sys
import threading
from pathlib import Path

import psutil
import pytest

from vision_workflow_builder.workers import parent_watch

SRC = Path(__file__).resolve().parents[3] / "src"
WAIT_SECONDS = 30.0
ORPHAN_CHILD = (
    "import sys, time\n"
    "from vision_workflow_builder.workers import parent_watch\n"
    "parent_watch.start()\n"
    "print('ready', flush=True)\n"
    "time.sleep(60)\n"
)
STAND_IN_SERVER = (
    "import os, subprocess, sys\n"
    "child = subprocess.Popen([sys.executable, '-c', sys.argv[1]], stdout=subprocess.PIPE, text=True,\n"
    "                         env={**os.environ, 'VWB_PARENT_PID': str(os.getpid())})\n"
    "child.stdout.readline()\n"
    "print(child.pid, flush=True)\n"
    "child.wait()\n"
)


def test_parent_pid_reads_the_variable(monkeypatch: pytest.MonkeyPatch) -> None:
    """The server id comes from the variable; anything unusable means nothing is watched.

    Args:
        monkeypatch: Pytest helper.
    """
    monkeypatch.delenv(parent_watch.PARENT_VAR, raising=False)
    assert parent_watch.parent_pid() == 0 and parent_watch.start() is None
    monkeypatch.setenv(parent_watch.PARENT_VAR, "not a number")
    assert parent_watch.parent_pid() == 0
    monkeypatch.setenv(parent_watch.PARENT_VAR, "1234")
    assert parent_watch.parent_pid() == 1234


def test_pid_alive_tells_running_from_ended_processes() -> None:
    """The running test process is alive, an ended one is not, and an unnamed one counts as alive."""
    assert parent_watch.pid_alive(os.getpid()) and parent_watch.pid_alive(0)
    with subprocess.Popen([sys.executable, "-c", "pass"]) as process:
        process.wait(WAIT_SECONDS)
        assert not parent_watch.pid_alive(process.pid)


def test_watch_ends_the_worker_when_the_wait_returns() -> None:
    """When the server is gone, the worker is ended with the dedicated exit code."""
    codes: list[int] = []
    parent_watch.watch(7, codes.append, lambda pid: None)
    assert codes == [parent_watch.EXIT_CODE]


def test_start_watches_the_named_server_on_a_daemon_thread(monkeypatch: pytest.MonkeyPatch) -> None:
    """A named server is watched by a daemon thread that stays blocked while the server lives.

    Args:
        monkeypatch: Pytest helper.
    """
    monkeypatch.setenv(parent_watch.PARENT_VAR, str(os.getpid()))
    monkeypatch.setattr(parent_watch, "wait_posix", lambda pid: threading.Event().wait())
    monkeypatch.setattr(parent_watch, "wait_windows", lambda pid: threading.Event().wait())
    thread = parent_watch.start()
    assert thread is not None and thread.daemon and thread.is_alive()


def test_worker_ends_when_its_server_is_killed() -> None:
    """A worker that started the watch exits by itself once the server that named itself is killed."""
    environment = {
        **{name: value for name, value in os.environ.items() if not name.startswith("COV_CORE_")},
        "PYTHONPATH": str(SRC),
    }
    with subprocess.Popen(
        [sys.executable, "-c", STAND_IN_SERVER, ORPHAN_CHILD],
        env=environment,
        stdout=subprocess.PIPE,
        text=True,
    ) as server:
        try:
            assert server.stdout is not None
            worker = psutil.Process(int(server.stdout.readline()))
            server.kill()
            worker.wait(WAIT_SECONDS)
        finally:
            server.kill()
    assert not worker.is_running()
