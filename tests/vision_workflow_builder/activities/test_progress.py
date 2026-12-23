"""Tests for vision_workflow_builder.activities.progress."""

import threading

from vision_workflow_builder.activities.progress import ProgressCoalescer

WAIT_SECONDS = 30.0
LONG_INTERVAL = 3600.0


class Writes:
    """Collects the reports written by a coalescer."""

    def __init__(self, expected: int = 0) -> None:
        """Start empty.

        Args:
            expected: Number of writes that sets ``enough``.
        """
        self.items: list[tuple[float, str]] = []
        self.enough = threading.Event()
        self._expected = expected

    def __call__(self, progress: float, message: str) -> None:
        """Record one write.

        Args:
            progress: Fraction done.
            message: Status text.
        """
        self.items.append((progress, message))
        if len(self.items) >= self._expected:
            self.enough.set()


class Clock:
    """Clock the test moves by hand."""

    def __init__(self) -> None:
        """Start at zero."""
        self.now = 0.0

    def __call__(self) -> float:
        """Read the clock.

        Returns:
            Current time in seconds.
        """
        return self.now


def test_first_report_is_written_at_once_and_later_ones_wait() -> None:
    """Only the first report of an interval is written; the latest of the rest waits for close."""
    writes = Writes()
    coalescer = ProgressCoalescer(writes, LONG_INTERVAL)
    coalescer.offer(0.1, "first")
    coalescer.offer(0.2, "second")
    coalescer.offer(0.3, "")
    assert writes.items == [(0.1, "first")]
    coalescer.close()
    assert writes.items == [(0.1, "first"), (0.3, "second")]
    coalescer.offer(0.4, "late")
    coalescer.close()
    assert len(writes.items) == 2


def test_timer_writes_the_latest_report_when_the_interval_ends() -> None:
    """A report kept back is written by the timer, once, with the latest value."""
    writes = Writes(expected=2)
    clock = Clock()
    coalescer = ProgressCoalescer(writes, 0.05, clock)
    coalescer.offer(0.1, "a")
    clock.now = 0.01
    coalescer.offer(0.2, "b")
    coalescer.offer(0.3, "c")
    assert writes.enough.wait(WAIT_SECONDS)
    assert writes.items == [(0.1, "a"), (0.3, "c")]
    coalescer.close()
    assert len(writes.items) == 2


def test_report_after_the_interval_is_written_at_once() -> None:
    """When the interval has passed, a report is written without a timer."""
    writes = Writes()
    clock = Clock()
    coalescer = ProgressCoalescer(writes, 1.0, clock)
    coalescer.offer(0.1, "a")
    clock.now = 1.5
    coalescer.offer(0.2, "b")
    assert writes.items == [(0.1, "a"), (0.2, "b")]


def test_zero_interval_writes_every_report() -> None:
    """With no interval nothing is kept back."""
    writes = Writes()
    coalescer = ProgressCoalescer(writes, 0.0)
    for value in (0.1, 0.2, 0.3):
        coalescer.offer(value, "")
    assert [item[0] for item in writes.items] == [0.1, 0.2, 0.3]


def test_discard_drops_the_pending_report_and_stops_the_timer() -> None:
    """Discarding forgets what waits, cancels the timer and ignores later reports."""
    writes = Writes()
    coalescer = ProgressCoalescer(writes, LONG_INTERVAL)
    coalescer.offer(0.1, "a")
    coalescer.offer(0.2, "b")
    coalescer.discard()
    coalescer.offer(0.3, "c")
    coalescer.close()
    assert writes.items == [(0.1, "a")]


def test_timer_that_fires_after_discard_writes_nothing() -> None:
    """A timer callback that was already running when the coalescer was discarded does nothing."""
    writes = Writes()
    coalescer = ProgressCoalescer(writes, LONG_INTERVAL)
    coalescer.offer(0.1, "a")
    coalescer.offer(0.2, "b")
    coalescer.discard()
    coalescer._on_timer()
    assert writes.items == [(0.1, "a")]
