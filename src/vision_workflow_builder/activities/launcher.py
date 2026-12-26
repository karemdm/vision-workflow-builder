"""Start worker subprocesses, read their protocol lines, cancel them and watch their heartbeat.

Each run gets an activity folder holding ``spec.json``. Cancelling creates a ``cancel`` file in
that folder; a worker that does not exit within the grace period is killed with its whole process
tree. A watchdog kills workers that stay silent longer than the heartbeat timeout.

Workers must not outlive a server that crashed: on Windows each worker is bound to a kill-on-close
Job Object (``jobobject``); on POSIX each one gets the server's process id in ``VWB_PARENT_PID`` and
its own session, and ``workers.parent_watch`` ends it when the server is gone.
"""

import json
import logging
import os
import subprocess
import sys
import threading
import time
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from enum import StrEnum
from pathlib import Path
from typing import IO, Any

import psutil

from vision_workflow_builder.activities.errors import ActivityError, ActivityErrorCode, ProtocolError
from vision_workflow_builder.activities.jobobject import bind_to_server
from vision_workflow_builder.activities.protocol import WorkerMessage, parse_line
from vision_workflow_builder.activities.settings import (
    CANCEL_FILE_NAME,
    INPUT_FILE_NAME,
    SPEC_FILE_NAME,
    STDERR_FILE_NAME,
    LauncherSettings,
)

LOGGER = logging.getLogger(__name__)
WORKER_ENVIRONMENT = {"PYTHONUNBUFFERED": "1", "PYTHONIOENCODING": "utf-8"}
PARENT_PID_VARIABLE = "VWB_PARENT_PID"  # read by ``workers.parent_watch``


class KillReason(StrEnum):
    """Why the launcher killed a worker."""

    CANCEL = "cancel"
    WATCHDOG = "watchdog"
    REQUESTED = "requested"


@dataclass(frozen=True)
class WorkerExit:
    """How a worker process ended.

    Attributes:
        returncode: Exit code of the worker process.
        cancel_requested: Whether a cancel was requested before it ended.
        killed: Why the launcher killed it, or ``None`` when it exited by itself.
    """

    returncode: int
    cancel_requested: bool
    killed: KillReason | None


MessageCallback = Callable[[WorkerMessage], None]
InvalidLineCallback = Callable[[str, ProtocolError], None]
ExitCallback = Callable[[WorkerExit], None]


def kill_process_tree(pid: int, wait_seconds: float) -> None:
    """Kill a process and all its descendants, ignoring processes that are already gone.

    Args:
        pid: Identifier of the root process.
        wait_seconds: How long to wait for the killed processes to disappear.
    """
    try:
        root = psutil.Process(pid)
        processes = [*root.children(recursive=True), root]
    except psutil.NoSuchProcess:
        return
    for process in processes:
        try:
            process.kill()
        except (psutil.NoSuchProcess, psutil.AccessDenied):
            LOGGER.debug("process %s already gone or not killable", process.pid)
    psutil.wait_procs(processes, timeout=wait_seconds)


def build_command(entry: Sequence[str], activity_dir: Path, interpreter: str | None = None) -> list[str]:
    """Build the command line of a worker.

    Args:
        entry: Arguments after the interpreter, e.g. ``["-m", "package.module"]`` or a script path.
        activity_dir: Activity folder, passed as the last argument.
        interpreter: Python interpreter of the worker's environment; defaults to the current one.

    Returns:
        The full command.
    """
    return [interpreter or sys.executable, *entry, str(activity_dir)]


def write_spec(activity_dir: Path, activity_id: str, spec: Mapping[str, Any]) -> Path:
    """Write ``spec.json`` atomically into the activity folder.

    Args:
        activity_dir: Activity folder (created when missing).
        activity_id: Identifier of the activity, stored as ``"activity"``.
        spec: Worker parameters.

    Returns:
        Path of the written file.
    """
    activity_dir.mkdir(parents=True, exist_ok=True)
    target = activity_dir / SPEC_FILE_NAME
    temporary = target.with_suffix(".json.tmp")
    temporary.write_text(json.dumps({**spec, "activity": activity_id}, indent=2), encoding="utf-8")
    os.replace(temporary, target)
    return target


def write_input(activity_dir: Path, document: Mapping[str, Any]) -> Path:
    """Write the large input of an activity atomically into its folder.

    The worker finds it through the ``input_file`` parameter of ``spec.json`` and merges it into its
    parameters, so big inputs (item lists, documents) stay out of the database.

    Args:
        activity_dir: Activity folder (created when missing).
        document: Input parameters of the worker.

    Returns:
        Path of the written file.
    """
    activity_dir.mkdir(parents=True, exist_ok=True)
    target = activity_dir / INPUT_FILE_NAME
    temporary = target.with_suffix(".json.tmp")
    temporary.write_text(json.dumps(document), encoding="utf-8")
    os.replace(temporary, target)
    return target


class WorkerProcess:
    """A running worker subprocess and the threads that read and watch it."""

    def __init__(
        self,
        activity_id: str,
        activity_dir: Path,
        command: Sequence[str],
        *,
        on_message: MessageCallback,
        on_invalid_line: InvalidLineCallback | None = None,
        on_exit: ExitCallback | None = None,
        settings: LauncherSettings | None = None,
        env: Mapping[str, str] | None = None,
    ) -> None:
        """Prepare the worker; call ``start`` to run it.

        Args:
            activity_id: Identifier of the activity; messages for another activity are rejected.
            activity_dir: Activity folder (working directory of the worker).
            command: Full command line.
            on_message: Called on the reader thread for every valid message.
            on_invalid_line: Called for every line that is not a valid message.
            on_exit: Called once when the worker ended and its output is fully read.
            settings: Timing settings.
            env: Extra environment variables for the worker.
        """
        self.activity_id = activity_id
        self.activity_dir = activity_dir
        self.command = list(command)
        self.settings = settings or LauncherSettings()
        self._on_message = on_message
        self._on_invalid_line = on_invalid_line
        self._on_exit = on_exit
        self._env = {
            **os.environ,
            **WORKER_ENVIRONMENT,
            PARENT_PID_VARIABLE: str(os.getpid()),
            **(env or {}),
        }
        self._lock = threading.Lock()
        self._finished = threading.Event()
        self._process: subprocess.Popen[str] | None = None
        self._stderr: IO[str] | None = None
        self._last_seen = time.monotonic()
        self._cancel_deadline: float | None = None
        self._killed: KillReason | None = None
        self._exit: WorkerExit | None = None

    @property
    def pid(self) -> int | None:
        """Return the process identifier of the worker.

        Returns:
            The pid, or ``None`` before ``start``.
        """
        return None if self._process is None else self._process.pid

    @property
    def outcome(self) -> WorkerExit | None:
        """Return how the worker ended.

        Returns:
            The exit description, or ``None`` while it runs.
        """
        return self._exit

    def start(self) -> None:
        """Start the worker process and its reader and monitor threads.

        Raises:
            ActivityError: With ``LAUNCH_FAILED`` when the process cannot be started.
        """
        self._stderr = (self.activity_dir / STDERR_FILE_NAME).open("w", encoding="utf-8")
        try:
            self._process = subprocess.Popen(  # noqa: S603 - the command is built by the server
                self.command,
                cwd=self.activity_dir,
                env=self._env,
                stdin=subprocess.DEVNULL,
                stdout=subprocess.PIPE,
                stderr=self._stderr,
                text=True,
                encoding="utf-8",
                errors="replace",
                bufsize=1,
                creationflags=getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0),
                start_new_session=os.name != "nt",
            )
        except OSError as error:
            self._stderr.close()
            raise ActivityError(ActivityErrorCode.LAUNCH_FAILED, f"cannot start worker: {error}") from error
        bind_to_server(self._process.pid)
        self._last_seen = time.monotonic()
        threading.Thread(
            target=self._read_output, name=f"worker-reader-{self.activity_id}", daemon=True
        ).start()
        threading.Thread(target=self._monitor, name=f"worker-monitor-{self.activity_id}", daemon=True).start()

    def request_cancel(self) -> None:
        """Ask the worker to stop: start the grace period, then create the cancel file.

        The grace period starts first and a failure to create the file is only logged, so the
        watchdog still kills a worker that never gets to see the request.
        """
        with self._lock:
            if self._cancel_deadline is None:
                self._cancel_deadline = time.monotonic() + self.settings.cancel_grace
        try:
            (self.activity_dir / CANCEL_FILE_NAME).touch()
        except OSError:
            LOGGER.exception("could not create the cancel file of activity %s", self.activity_id)

    def kill(self, reason: KillReason = KillReason.REQUESTED) -> None:
        """Kill the worker and its whole process tree.

        Args:
            reason: Why it is killed; only the first reason is kept.
        """
        with self._lock:
            if self._process is None or self._finished.is_set():
                return
            if self._killed is None:
                self._killed = reason
            pid = self._process.pid
        LOGGER.warning("killing worker of activity %s (%s)", self.activity_id, reason)
        kill_process_tree(pid, self.settings.kill_wait)

    def wait(self, timeout: float | None = None) -> WorkerExit | None:
        """Wait until the worker ended and its output is fully read.

        Args:
            timeout: Maximum seconds to wait, or ``None`` to wait forever.

        Returns:
            How it ended, or ``None`` on timeout.
        """
        self._finished.wait(timeout)
        return self._exit

    def _read_output(self) -> None:
        """Read stdout lines until the worker closes it, then record the exit (reader thread)."""
        process = self._process
        if process is None or process.stdout is None:  # pragma: no cover - start() guarantees both
            return
        for line in process.stdout:
            if line.strip():
                self._handle_line(line)
        returncode = process.wait()
        if self._stderr is not None:
            self._stderr.close()
        with self._lock:
            self._exit = WorkerExit(returncode, self._cancel_deadline is not None, self._killed)
            self._finished.set()
        if self._on_exit is not None:
            self._call_safely(self._on_exit, self._exit)

    def _handle_line(self, line: str) -> None:
        """Parse one stdout line and dispatch it.

        Args:
            line: Raw line.
        """
        try:
            message = parse_line(line, self.activity_id)
        except ProtocolError as error:
            LOGGER.debug("invalid worker line for activity %s: %s", self.activity_id, error.message)
            if self._on_invalid_line is not None:
                self._call_safely(self._on_invalid_line, line.rstrip("\r\n"), error)
            return
        self._last_seen = time.monotonic()
        self._call_safely(self._on_message, message)

    def _monitor(self) -> None:
        """Kill the worker when the cancel grace period ends or its heartbeat stops (monitor thread)."""
        while not self._finished.wait(self.settings.monitor_interval):
            now = time.monotonic()
            with self._lock:
                deadline = self._cancel_deadline
            if deadline is not None and now >= deadline:
                self.kill(KillReason.CANCEL)
                return
            if now - self._last_seen > self.settings.heartbeat_timeout:
                self.kill(KillReason.WATCHDOG)
                return

    def _call_safely(self, callback: Callable[..., None], *arguments: Any) -> None:  # noqa: ANN401
        """Run a callback, logging its errors so the reader thread keeps going.

        Args:
            callback: Function to call.
            *arguments: Its arguments.
        """
        try:
            callback(*arguments)
        except Exception:
            LOGGER.exception("callback failed for activity %s", self.activity_id)


def launch_worker(
    activity_id: str,
    activity_dir: Path,
    spec: Mapping[str, Any],
    entry: Sequence[str],
    *,
    on_message: MessageCallback,
    on_invalid_line: InvalidLineCallback | None = None,
    on_exit: ExitCallback | None = None,
    interpreter: str | None = None,
    settings: LauncherSettings | None = None,
    env: Mapping[str, str] | None = None,
) -> WorkerProcess:
    """Write the spec, then start a worker for an activity.

    Args:
        activity_id: Identifier of the activity.
        activity_dir: Activity folder; created when missing, a stale cancel file is removed.
        spec: Worker parameters written to ``spec.json``.
        entry: Arguments after the interpreter (module or script).
        on_message: Called for every valid message.
        on_invalid_line: Called for every invalid line.
        on_exit: Called once when the worker ended.
        interpreter: Python interpreter of the worker's environment; defaults to the current one.
        settings: Timing settings.
        env: Extra environment variables.

    Returns:
        The started worker.
    """
    write_spec(activity_dir, activity_id, spec)
    (activity_dir / CANCEL_FILE_NAME).unlink(missing_ok=True)
    worker = WorkerProcess(
        activity_id,
        activity_dir,
        build_command(entry, activity_dir, interpreter),
        on_message=on_message,
        on_invalid_line=on_invalid_line,
        on_exit=on_exit,
        settings=settings,
        env=env,
    )
    worker.start()
    return worker
