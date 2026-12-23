"""Tests for vision_workflow_builder.activities.launcher, including runs of tiny fake workers."""

import contextlib
import json
import logging
import os
import subprocess
import sys
import threading
from pathlib import Path

import psutil  # type: ignore[import-untyped]
import pytest

from vision_workflow_builder.activities.errors import ActivityError, ActivityErrorCode, ProtocolError
from vision_workflow_builder.activities.launcher import (
    KillReason,
    WorkerExit,
    WorkerProcess,
    build_command,
    kill_process_tree,
    launch_worker,
    write_spec,
)
from vision_workflow_builder.activities.protocol import MessageType, WorkerMessage
from vision_workflow_builder.activities.settings import LauncherSettings

REPO_ROOT = Path(__file__).resolve().parents[3]
FIXTURES = REPO_ROOT / "tests" / "fixtures" / "workers"
WORKER_ENV = {"PYTHONPATH": str(REPO_ROOT / "src")}
RELAXED = LauncherSettings(heartbeat_timeout=60, cancel_grace=0.5, monitor_interval=0.05)
STRICT = LauncherSettings(heartbeat_timeout=1.0, cancel_grace=0.5, monitor_interval=0.05)
WAIT_SECONDS = 30.0
STAND_IN_SERVER = """
import sys
import threading
from pathlib import Path
from vision_workflow_builder.activities.launcher import launch_worker
from vision_workflow_builder.activities.protocol import MessageType

hello = threading.Event()
info = {}


def on_message(message):
    if message.type is MessageType.HELLO:
        info.update(message.payload)
        hello.set()


worker = launch_worker(
    "act-1", Path(sys.argv[1]), {}, [sys.argv[2]], on_message=on_message, env={"PYTHONPATH": sys.argv[3]}
)
hello.wait(30)
print(worker.pid, info["child"], flush=True)
threading.Event().wait()
"""


@pytest.fixture(autouse=True)
def no_subprocess_coverage(monkeypatch: pytest.MonkeyPatch) -> None:
    """Keep pytest-cov out of the fake workers (workers are excluded from coverage).

    Args:
        monkeypatch: Pytest helper to change the environment.
    """
    for name in list(os.environ):
        if name.startswith("COV_CORE_"):
            monkeypatch.delenv(name)


class Recorder:
    """Collects what a worker sends."""

    def __init__(self) -> None:
        """Start empty."""
        self.messages: list[WorkerMessage] = []
        self.invalid: list[str] = []
        self.exits: list[WorkerExit] = []
        self.hello = threading.Event()

    def on_message(self, message: WorkerMessage) -> None:
        """Record a message.

        Args:
            message: Valid message.
        """
        self.messages.append(message)
        if message.type is MessageType.HELLO:
            self.hello.set()

    def on_invalid_line(self, line: str, error: ProtocolError) -> None:
        """Record an invalid line.

        Args:
            line: Raw line.
            error: Why it is invalid.
        """
        self.invalid.append(line)

    def on_exit(self, outcome: WorkerExit) -> None:
        """Record the exit.

        Args:
            outcome: How the worker ended.
        """
        self.exits.append(outcome)

    def types(self) -> list[MessageType]:
        """List the message types received, without heartbeats.

        Returns:
            Message types in order.
        """
        return [message.type for message in self.messages if message.type is not MessageType.HEARTBEAT]


def run_fixture(name: str, folder: Path, recorder: Recorder, settings: LauncherSettings) -> WorkerProcess:
    """Launch one of the fake workers.

    Args:
        name: Fixture script name without extension.
        folder: Activity folder.
        recorder: Collects callbacks.
        settings: Launcher settings.

    Returns:
        The started worker.
    """
    return launch_worker(
        "act-1",
        folder,
        {"value": 7},
        [str(FIXTURES / f"{name}.py")],
        on_message=recorder.on_message,
        on_invalid_line=recorder.on_invalid_line,
        on_exit=recorder.on_exit,
        settings=settings,
        env=WORKER_ENV,
    )


def finish(worker: WorkerProcess) -> WorkerExit:
    """Wait for a worker to end.

    Args:
        worker: Worker to wait for.

    Returns:
        How it ended.
    """
    outcome = worker.wait(WAIT_SECONDS)
    assert outcome is not None, "worker did not end in time"
    return outcome


def test_build_command_defaults_to_current_interpreter(tmp_path: Path) -> None:
    """The interpreter defaults to sys.executable and the folder comes last."""
    assert build_command(["-m", "pkg"], tmp_path) == [sys.executable, "-m", "pkg", str(tmp_path)]
    assert build_command(["w.py"], tmp_path, "/env/python")[0] == "/env/python"


def test_write_spec_adds_activity_and_creates_folder(tmp_path: Path) -> None:
    """The spec is written atomically with the activity identifier."""
    path = write_spec(tmp_path / "new", "act-1", {"epochs": 2})
    assert json.loads(path.read_text(encoding="utf-8")) == {"epochs": 2, "activity": "act-1"}
    assert not path.with_suffix(".json.tmp").exists()


def test_kill_process_tree_ignores_missing_process(tmp_path: Path) -> None:
    """Killing a process that no longer exists does nothing."""
    process = psutil.Popen([sys.executable, "-c", "pass"], cwd=tmp_path)
    process.wait()
    kill_process_tree(process.pid, 1.0)


def test_launch_failure_is_reported(tmp_path: Path) -> None:
    """A missing interpreter raises a coded launch error."""
    recorder = Recorder()
    with pytest.raises(ActivityError) as raised:
        launch_worker(
            "act-1",
            tmp_path,
            {},
            ["w.py"],
            on_message=recorder.on_message,
            interpreter=str(tmp_path / "missing-python"),
        )
    assert raised.value.code is ActivityErrorCode.LAUNCH_FAILED


def test_kill_before_start_and_initial_state(tmp_path: Path) -> None:
    """A worker that was not started has no pid and ignores kill."""
    worker = WorkerProcess("act-1", tmp_path, ["x"], on_message=Recorder().on_message)
    worker.kill()
    assert worker.pid is None and worker.outcome is None
    assert worker.wait(0.01) is None


def test_normal_run(tmp_path: Path) -> None:
    """A normal worker reports every message, its garbage line and a clean exit."""
    recorder = Recorder()
    worker = run_fixture("normal", tmp_path, recorder, RELAXED)
    assert worker.pid is not None
    outcome = finish(worker)
    assert outcome == WorkerExit(0, cancel_requested=False, killed=None)
    assert worker.outcome == outcome and recorder.exits == [outcome]
    assert recorder.types() == [
        MessageType.HELLO,
        MessageType.PROGRESS,
        MessageType.EPOCH,
        MessageType.RESULT,
        MessageType.DONE,
    ]
    assert any(message.type is MessageType.HEARTBEAT for message in recorder.messages)
    results = [
        message.payload["result"] for message in recorder.messages if message.type is MessageType.RESULT
    ]
    assert results == [{"value": 7}]
    assert recorder.invalid == ["not a protocol line"]


def test_error_run(tmp_path: Path) -> None:
    """A failing worker reports its error and a non-zero exit code."""
    recorder = Recorder()
    outcome = finish(run_fixture("failing", tmp_path, recorder, RELAXED))
    assert outcome.returncode == 1 and outcome.killed is None
    assert recorder.types() == [MessageType.HELLO, MessageType.ERROR]
    assert recorder.messages[-1].payload["message"] == "Something went wrong"


def test_cooperative_cancel(tmp_path: Path) -> None:
    """A worker that polls the cancel file stops by itself within the grace period."""
    recorder = Recorder()
    worker = run_fixture("cooperative", tmp_path, recorder, RelaxedCancel.SETTINGS)
    assert recorder.hello.wait(WAIT_SECONDS)
    worker.request_cancel()
    outcome = finish(worker)
    assert outcome == WorkerExit(0, cancel_requested=True, killed=None)
    assert recorder.types()[-1] is MessageType.LOG


def test_ignored_cancel_kills_whole_tree(tmp_path: Path) -> None:
    """A worker that ignores the cancel file is killed with its child process after the grace period."""
    recorder = Recorder()
    worker = run_fixture("ignores_cancel", tmp_path, recorder, RELAXED)
    assert recorder.hello.wait(WAIT_SECONDS)
    child = int(recorder.messages[0].payload["child"])
    worker.request_cancel()
    worker.request_cancel()
    assert (tmp_path / "cancel").exists()
    outcome = finish(worker)
    assert outcome.cancel_requested and outcome.killed is KillReason.CANCEL
    # Killing is asynchronous on Windows and a busy machine can delay it: wait for the child to go.
    with contextlib.suppress(psutil.NoSuchProcess):
        psutil.Process(child).wait(timeout=WAIT_SECONDS)


def test_silent_worker_is_killed_by_watchdog(tmp_path: Path) -> None:
    """A worker without heartbeat is killed once the timeout passes."""
    recorder = Recorder()
    outcome = finish(run_fixture("silent", tmp_path, recorder, STRICT))
    assert outcome.killed is KillReason.WATCHDOG and not outcome.cancel_requested


def test_failing_callback_is_logged(tmp_path: Path, caplog: pytest.LogCaptureFixture) -> None:
    """An exception in a callback is logged and does not stop the reader."""
    recorder = Recorder()
    worker = launch_worker(
        "act-1",
        tmp_path,
        {},
        [str(FIXTURES / "failing.py")],
        on_message=FailingCallback.on_message,
        on_exit=recorder.on_exit,
        settings=RELAXED,
        env=WORKER_ENV,
    )
    with caplog.at_level(logging.ERROR):
        finish(worker)
    assert recorder.exits and "callback failed" in caplog.text


def test_unwritable_cancel_file_is_logged_and_the_watchdog_still_kills(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    """An unwritable cancel file is logged, and the grace period still ends in a kill."""
    recorder = Recorder()
    worker = run_fixture("ignores_cancel", tmp_path, recorder, RELAXED)
    assert recorder.hello.wait(WAIT_SECONDS)
    monkeypatch.setattr(Path, "touch", refuse_touch)
    with caplog.at_level(logging.ERROR):
        worker.request_cancel()
    outcome = finish(worker)
    assert outcome.cancel_requested and outcome.killed is KillReason.CANCEL
    assert "could not create the cancel file" in caplog.text and not (tmp_path / "cancel").exists()


def test_workers_die_when_the_server_is_killed(tmp_path: Path) -> None:
    """A hard kill of the server takes its worker and the worker's child with it."""
    command = [
        sys.executable,
        "-c",
        STAND_IN_SERVER,
        str(tmp_path),
        str(FIXTURES / "ignores_cancel.py"),
        WORKER_ENV["PYTHONPATH"],
    ]
    environment = {**os.environ, **WORKER_ENV}
    with subprocess.Popen(command, env=environment, stdout=subprocess.PIPE, text=True) as server:
        try:
            assert server.stdout is not None
            worker_pid, child_pid = (int(value) for value in server.stdout.readline().split())
            victims = [psutil.Process(worker_pid), psutil.Process(child_pid)]
            server.kill()
            _, alive = psutil.wait_procs(victims, timeout=WAIT_SECONDS)
            assert alive == []
        finally:
            server.kill()


class RelaxedCancel:
    """Settings with a long grace period, so a cooperative worker has time to stop."""

    SETTINGS = LauncherSettings(heartbeat_timeout=60, cancel_grace=20, monitor_interval=0.05)


class FailingCallback:
    """Callback that always raises."""

    @staticmethod
    def on_message(message: WorkerMessage) -> None:
        """Raise on every message.

        Args:
            message: Ignored message.

        Raises:
            RuntimeError: Always.
        """
        raise RuntimeError("callback bug")


def refuse_touch(self: Path, *arguments: object, **options: object) -> None:
    """Stand-in for ``Path.touch`` on a folder that cannot be written.

    Args:
        self: The path.
        *arguments: Ignored.
        **options: Ignored.

    Raises:
        PermissionError: Always.
    """
    raise PermissionError(f"read-only folder: {self}")
