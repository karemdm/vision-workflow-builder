"""End a worker as soon as the server that started it is gone.

A server that stops abruptly (killed from the task manager, console closed) cannot kill its workers.
The launcher names the server in the worker's environment (``PARENT_VAR``); ``start`` watches that
process on a daemon thread and ends the worker, and the processes it started, when the server exits.
On Windows the server's Job Object already does this for the whole tree; this watcher is what covers
POSIX systems, where it is the only protection.

Limits: a worker that never calls ``start`` (it does not use ``Heartbeat``) is not protected on POSIX,
and a worker stuck in a native call still ends, because the watcher thread calls ``os._exit``.

Adapted from karemdm/activelabel (Apache-2.0), ``training/workers/parent_watch.py``. Standard library
only, like ``emit``, because workers may run in another environment.
"""

import ctypes
import os
import signal
import sys
import threading
from collections.abc import Callable
from typing import Any

PARENT_VAR = "VWB_PARENT_PID"
EXIT_CODE = 3
POLL_SECONDS = 1.0
SYNCHRONIZE = 0x00100000
WAIT_OBJECT_0 = 0
INFINITE = 0xFFFFFFFF
ERROR_INVALID_PARAMETER = 87


def parent_pid() -> int:
    """Read the identifier of the server that started this worker.

    Returns:
        The id from ``PARENT_VAR``, or 0 when it is missing or not a number (nothing is watched).
    """
    try:
        return int(os.environ.get(PARENT_VAR, "0"))
    except ValueError:
        return 0


def pid_alive(pid: int) -> bool:
    """Tell whether a process id names a running process.

    Args:
        pid: Process identifier; 0 or less names none and counts as alive (nothing to watch).

    Returns:
        ``False`` only when the process surely ended; one this worker may not inspect counts as alive.
    """
    if pid <= 0:
        return True
    if sys.platform == "win32":
        kernel32: Any = ctypes.WinDLL("kernel32", use_last_error=True)
        kernel32.OpenProcess.restype = ctypes.c_void_p
        handle = kernel32.OpenProcess(SYNCHRONIZE, False, pid)
        if not handle:
            return ctypes.get_last_error() != ERROR_INVALID_PARAMETER
        try:
            return bool(kernel32.WaitForSingleObject(ctypes.c_void_p(handle), 0) != WAIT_OBJECT_0)
        finally:
            kernel32.CloseHandle(ctypes.c_void_p(handle))
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except OSError:  # PermissionError: it exists but belongs to someone else
        return True
    return True


def wait_windows(pid: int) -> None:
    """Block until a Windows process ends, returning at once when it is already gone.

    The handle is opened once, so an id that Windows reuses later is not mistaken for the server.

    Args:
        pid: Process identifier of the server.
    """
    if sys.platform != "win32":
        return
    kernel32: Any = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel32.OpenProcess.restype = ctypes.c_void_p
    handle = kernel32.OpenProcess(SYNCHRONIZE, False, pid)
    if not handle:
        if ctypes.get_last_error() == ERROR_INVALID_PARAMETER:
            return
        threading.Event().wait()  # not allowed to watch it: never report it gone
    try:
        kernel32.WaitForSingleObject(ctypes.c_void_p(handle), INFINITE)
    finally:
        kernel32.CloseHandle(ctypes.c_void_p(handle))


def wait_posix(pid: int, poll: float = POLL_SECONDS) -> None:
    """Block until a process ends or this process gets a new parent.

    Args:
        pid: Process identifier of the server.
        poll: Seconds between two checks.
    """
    first = os.getppid()
    pause = threading.Event()
    while pid_alive(pid) and os.getppid() == first:
        pause.wait(poll)


def exit_with_group(code: int) -> None:
    """End the worker without cleanup, taking its process group with it where it leads one.

    The launcher starts workers in their own session on POSIX, so the group holds the worker and
    everything it started. On Windows the server's Job Object ends the tree; here only the worker ends.

    Args:
        code: Exit code.
    """
    if sys.platform != "win32" and os.getpgrp() == os.getpid():
        os.killpg(os.getpgrp(), signal.SIGKILL)
    os._exit(code)


def watch(
    pid: int,
    on_gone: Callable[[int], object] = exit_with_group,
    wait: Callable[[int], None] | None = None,
) -> None:
    """Wait for the server to end, then end the worker (runs on the watcher thread).

    Args:
        pid: Process identifier of the server.
        on_gone: What ends the worker; called with ``EXIT_CODE``.
        wait: Function that blocks until the server ends; the platform one by default.
    """
    if wait is None:
        wait = wait_windows if sys.platform == "win32" else wait_posix
    wait(pid)
    on_gone(EXIT_CODE)


def start() -> threading.Thread | None:
    """Watch the server named in ``PARENT_VAR`` on a daemon thread.

    Returns:
        The watcher thread, or ``None`` when no server was named.
    """
    pid = parent_pid()
    if pid <= 0:
        return None
    thread = threading.Thread(target=watch, args=(pid,), name="parent-watch", daemon=True)
    thread.start()
    return thread
