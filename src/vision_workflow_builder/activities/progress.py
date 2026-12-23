"""Coalesce the progress messages of one worker into a few writes per second.

A worker may report progress far more often than anyone can read it, and each report is a database
write. ``ProgressCoalescer`` writes the first report at once, keeps only the latest report that
arrives within the next interval and writes it when the interval ends (a timer thread), and writes
whatever is pending when the run finishes. At most one write per interval, plus the final one.
"""

import threading
import time
from collections.abc import Callable

DEFAULT_PROGRESS_INTERVAL_SECONDS = 0.5

ProgressWriter = Callable[[float, str], None]


class ProgressCoalescer:
    """Rate-limits the progress writes of one activity, keeping the latest value."""

    def __init__(
        self,
        write: ProgressWriter,
        interval: float = DEFAULT_PROGRESS_INTERVAL_SECONDS,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        """Create the coalescer.

        Args:
            write: Stores and publishes one progress report; called with the progress and the text
                (empty keeps the current text). Calls never overlap.
            interval: Minimum seconds between two writes; 0 writes every report at once.
            clock: Monotonic clock in seconds.
        """
        self._write = write
        self._interval = interval
        self._clock = clock
        self._lock = threading.Lock()
        self._last_write: float | None = None
        self._pending: tuple[float, str] | None = None
        self._timer: threading.Timer | None = None
        self._closed = False

    def offer(self, progress: float, message: str) -> None:
        """Record a report: write it now when the interval allows, otherwise keep it for later.

        A report with an empty text keeps the text of the pending one.

        Args:
            progress: Fraction done.
            message: Status text; empty keeps the current one.
        """
        with self._lock:
            if self._closed:
                return
            if self._pending is not None and not message:
                message = self._pending[1]
            self._pending = (progress, message)
            wait = self._seconds_to_wait()
            if wait > 0:
                self._schedule(wait)
                return
            self._write_pending()

    def close(self) -> None:
        """Write the pending report, if any, and ignore every later one."""
        with self._lock:
            if self._closed:
                return
            self._closed = True
            if self._timer is not None:
                self._timer.cancel()
                self._timer = None
            self._write_pending()

    def discard(self) -> None:
        """Drop the pending report and ignore every later one (the run is being torn down)."""
        with self._lock:
            self._closed = True
            self._pending = None
            if self._timer is not None:
                self._timer.cancel()
                self._timer = None

    def _seconds_to_wait(self) -> float:
        """Tell how long until a write is allowed (caller holds the lock).

        Returns:
            Seconds; zero or less when a write may happen now.
        """
        if self._last_write is None:
            return 0.0
        return self._last_write + self._interval - self._clock()

    def _schedule(self, wait: float) -> None:
        """Make sure a timer will write the pending report (caller holds the lock).

        Args:
            wait: Seconds until the write is allowed.
        """
        if self._timer is not None:
            return
        self._timer = threading.Timer(wait, self._on_timer)
        self._timer.daemon = True
        self._timer.start()

    def _on_timer(self) -> None:
        """Write the pending report when the interval ended (timer thread)."""
        with self._lock:
            self._timer = None
            if not self._closed:
                self._write_pending()

    def _write_pending(self) -> None:
        """Write the pending report and note the time (caller holds the lock)."""
        pending, self._pending = self._pending, None
        if pending is None:
            return
        self._last_write = self._clock()
        self._write(*pending)
