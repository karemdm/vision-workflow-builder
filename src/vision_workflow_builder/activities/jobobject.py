"""Make worker processes die with the server, even when the server is killed.

On Windows the server owns one Job Object with the kill-on-close limit and every worker is assigned
to it. When the server process ends for any reason, including a hard crash or a kill from the task
manager, Windows closes the handle and terminates the whole job: the workers and everything they
started. Job Objects are reached through ``ctypes`` because neither the standard library nor
``psutil`` expose them.

On POSIX systems there is no equivalent that works from a threaded server without ``preexec_fn``
(unsafe with threads) or Linux-only ``prctl``. Workers instead watch the server themselves, see
``vision_workflow_builder.workers.parent_watch``; this module does nothing there.

The parent-death design is adapted from karemdm/activelabel (Apache-2.0).
"""

import ctypes
import logging
import sys
import threading
from ctypes import wintypes
from typing import Any

LOGGER = logging.getLogger(__name__)
JOB_OBJECT_EXTENDED_LIMIT_INFORMATION_CLASS = 9
JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x2000
PROCESS_SET_QUOTA = 0x0100
PROCESS_TERMINATE = 0x0001


class BasicLimitInformation(ctypes.Structure):
    """``JOBOBJECT_BASIC_LIMIT_INFORMATION`` of the Win32 API."""

    _fields_ = (
        ("PerProcessUserTimeLimit", ctypes.c_int64),
        ("PerJobUserTimeLimit", ctypes.c_int64),
        ("LimitFlags", wintypes.DWORD),
        ("MinimumWorkingSetSize", ctypes.c_size_t),
        ("MaximumWorkingSetSize", ctypes.c_size_t),
        ("ActiveProcessLimit", wintypes.DWORD),
        ("Affinity", ctypes.c_size_t),
        ("PriorityClass", wintypes.DWORD),
        ("SchedulingClass", wintypes.DWORD),
    )


class IoCounters(ctypes.Structure):
    """``IO_COUNTERS`` of the Win32 API."""

    _fields_ = tuple(
        (name, ctypes.c_uint64)
        for name in ("Read", "Write", "Other", "ReadBytes", "WriteBytes", "OtherBytes")
    )


class ExtendedLimitInformation(ctypes.Structure):
    """``JOBOBJECT_EXTENDED_LIMIT_INFORMATION`` of the Win32 API."""

    _fields_ = (
        ("BasicLimitInformation", BasicLimitInformation),
        ("IoInfo", IoCounters),
        ("ProcessMemoryLimit", ctypes.c_size_t),
        ("JobMemoryLimit", ctypes.c_size_t),
        ("PeakProcessMemoryUsed", ctypes.c_size_t),
        ("PeakJobMemoryUsed", ctypes.c_size_t),
    )


class KillOnCloseJob:
    """A Windows Job Object that terminates its processes when its last handle closes."""

    _handle: int

    def __init__(self) -> None:
        """Create the job and set the kill-on-close limit.

        Raises:
            OSError: On other platforms, or when Windows refuses to create or configure the job.
        """
        if sys.platform != "win32":
            raise OSError("Job Objects exist only on Windows")
        self._kernel32: Any = ctypes.WinDLL("kernel32", use_last_error=True)
        kernel32 = self._kernel32
        kernel32.CreateJobObjectW.restype = wintypes.HANDLE
        kernel32.CreateJobObjectW.argtypes = (wintypes.LPVOID, wintypes.LPCWSTR)
        kernel32.OpenProcess.restype = wintypes.HANDLE
        kernel32.OpenProcess.argtypes = (wintypes.DWORD, wintypes.BOOL, wintypes.DWORD)
        kernel32.SetInformationJobObject.argtypes = (
            wintypes.HANDLE,
            ctypes.c_int,
            wintypes.LPVOID,
            wintypes.DWORD,
        )
        kernel32.AssignProcessToJobObject.argtypes = (wintypes.HANDLE, wintypes.HANDLE)
        kernel32.CloseHandle.argtypes = (wintypes.HANDLE,)
        self._handle = self._kernel32.CreateJobObjectW(None, None)
        if not self._handle:
            raise ctypes.WinError(ctypes.get_last_error())
        information = ExtendedLimitInformation()
        information.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        configured = self._kernel32.SetInformationJobObject(
            self._handle,
            JOB_OBJECT_EXTENDED_LIMIT_INFORMATION_CLASS,
            ctypes.byref(information),
            ctypes.sizeof(information),
        )
        if not configured:
            error = ctypes.get_last_error()
            self._kernel32.CloseHandle(self._handle)
            raise ctypes.WinError(error)

    def assign(self, pid: int) -> bool:
        """Put a running process in the job; its future children join it too.

        Args:
            pid: Identifier of the process.

        Returns:
            ``True`` when the process is in the job, ``False`` when Windows refused (the process
            already ended, or it belongs to a job that forbids nesting).
        """
        process = self._kernel32.OpenProcess(PROCESS_SET_QUOTA | PROCESS_TERMINATE, False, pid)
        if not process:
            return False
        try:
            return bool(self._kernel32.AssignProcessToJobObject(self._handle, process))
        finally:
            self._kernel32.CloseHandle(process)

    def close(self) -> None:
        """Close the job handle, which terminates every process still in the job."""
        self._kernel32.CloseHandle(self._handle)


_JOB_LOCK = threading.Lock()
_JOB: KillOnCloseJob | None = None
_JOB_FAILED = False


def bind_to_server(pid: int) -> bool:
    """Make a worker process die when this server process dies (Windows only).

    The job is created on first use and kept for the life of the server process, so closing it is
    left to the operating system when the server ends.

    Args:
        pid: Identifier of the worker process.

    Returns:
        ``True`` when the worker is bound to the server's job; ``False`` on other platforms or when
        Windows refused (logged once for the job, per worker for the assignment).
    """
    global _JOB, _JOB_FAILED
    if sys.platform != "win32":
        return False
    with _JOB_LOCK:
        if _JOB is None and not _JOB_FAILED:
            try:
                _JOB = KillOnCloseJob()
            except OSError:
                _JOB_FAILED = True
                LOGGER.warning(
                    "could not create the worker job object; workers may outlive a crash", exc_info=True
                )
        job = _JOB
    if job is None:
        return False
    bound = job.assign(pid)
    if not bound:
        LOGGER.warning("could not bind worker process %s to the server job object", pid)
    return bound
