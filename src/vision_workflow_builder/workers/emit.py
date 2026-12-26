"""Helpers a worker uses to speak the worker protocol (standard library only).

A worker is started as ``python <entry> <activity folder>``. It reads ``spec.json`` from that
folder, writes one JSON line per message to stdout, keeps a heartbeat thread running and polls the
``cancel`` file between items, batches or steps.
"""

import json
import sys
import threading
import time
from collections.abc import Callable, Sequence
from pathlib import Path
from types import TracebackType
from typing import Any, Self, TextIO

from vision_workflow_builder.workers import parent_watch

PROTOCOL_VERSION = 1
CANCEL_FILE_NAME = "cancel"
SPEC_FILE_NAME = "spec.json"
INPUT_FILE_PARAM = "input_file"
DEFAULT_HEARTBEAT_SECONDS = 10.0
MIN_PROGRESS_INTERVAL_SECONDS = 0.5


def activity_dir_from_argv(argv: Sequence[str] | None = None) -> Path:
    """Return the activity folder passed as the last command-line argument.

    Args:
        argv: Command-line arguments; defaults to ``sys.argv``.

    Returns:
        The activity folder.

    Raises:
        SystemExit: When no argument was given.
    """
    arguments = list(sys.argv if argv is None else argv)
    if len(arguments) < 2:
        raise SystemExit("usage: <worker> <activity folder>")
    return Path(arguments[-1])


def read_spec(activity_dir: Path) -> dict[str, Any]:
    """Read the worker parameters.

    Args:
        activity_dir: Activity folder.

    Returns:
        The decoded ``spec.json``.
    """
    decoded: dict[str, Any] = json.loads((activity_dir / SPEC_FILE_NAME).read_text(encoding="utf-8"))
    return decoded


def read_params(activity_dir: Path, spec: dict[str, Any]) -> dict[str, Any]:
    """Return the worker parameters: those of ``spec.json`` plus the large input file, if named.

    Args:
        activity_dir: Activity folder.
        spec: The decoded ``spec.json``.

    Returns:
        The ``params`` of the spec; when they have an ``input_file`` the fields of that JSON object
        (a name inside the activity folder) are added and win over the spec's own.

    Raises:
        ValueError: When the input file is not a JSON object or leaves the activity folder.
        OSError: When the input file cannot be read.
    """
    params: dict[str, Any] = dict(spec.get("params") or {})
    name = params.pop(INPUT_FILE_PARAM, None)
    if name is None:
        return params
    path = activity_dir / str(name)
    if path.parent != activity_dir:
        raise ValueError(f"input file {name!r} is not inside the activity folder")
    document = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(document, dict):
        raise ValueError(f"input file {name!r} is not a JSON object")
    return {**params, **document}


def cancel_requested(activity_dir: Path) -> bool:
    """Tell whether the server asked the worker to stop.

    Args:
        activity_dir: Activity folder.

    Returns:
        ``True`` when the cancel file exists.
    """
    return (activity_dir / CANCEL_FILE_NAME).exists()


class Emitter:
    """Writes protocol lines for one activity; safe to use from several threads."""

    def __init__(
        self,
        activity_id: str,
        stream: TextIO | None = None,
        clock: Callable[[], float] = time.time,
        monotonic: Callable[[], float] = time.monotonic,
    ) -> None:
        """Create the emitter.

        Args:
            activity_id: Identifier of the activity, written on every line.
            stream: Output stream; defaults to ``sys.stdout``.
            clock: Wall clock used for the ``ts`` field.
            monotonic: Clock used to rate-limit progress messages.
        """
        self.activity_id = activity_id
        self._stream = stream if stream is not None else sys.stdout
        self._clock = clock
        self._monotonic = monotonic
        self._lock = threading.Lock()
        self._last_progress: float | None = None

    def emit(self, message_type: str, **fields: Any) -> None:  # noqa: ANN401
        """Write one protocol line and flush it.

        Args:
            message_type: Kind of message.
            **fields: Message-specific fields.
        """
        line = json.dumps(
            {"v": PROTOCOL_VERSION, "type": message_type, "ts": self._clock(), "activity": self.activity_id}
            | fields,
            default=str,
        )
        with self._lock:
            self._stream.write(line + "\n")
            self._stream.flush()

    def hello(self, **info: Any) -> None:  # noqa: ANN401
        """Announce that the worker started.

        Args:
            **info: Facts about the worker (versions, device...).
        """
        self.emit("hello", **info)

    def log(self, message: str) -> None:
        """Write an informational message.

        Args:
            message: Text to log.
        """
        self.emit("log", message=message)

    def warning(self, message: str) -> None:
        """Write a warning.

        Args:
            message: Text of the warning.
        """
        self.emit("warning", message=message)

    def progress(self, progress: float, message: str = "") -> bool:
        """Report progress, at most twice per second except for the final value.

        Args:
            progress: Fraction done, clamped to 0..1.
            message: Optional status text.

        Returns:
            ``True`` when a line was written, ``False`` when it was dropped by the rate limit.
        """
        value = min(max(progress, 0.0), 1.0)
        now = self._monotonic()
        with self._lock:
            recent = (
                self._last_progress is not None and now - self._last_progress < MIN_PROGRESS_INTERVAL_SECONDS
            )
            if recent and value < 1.0:
                return False
            self._last_progress = now
        self.emit("progress", progress=value, message=message)
        return True

    def heartbeat(self) -> None:
        """Signal that the worker is alive."""
        self.emit("heartbeat")

    def epoch(self, epoch: int, **metrics: Any) -> None:  # noqa: ANN401
        """Report the end of a training epoch.

        Args:
            epoch: Epoch number (zero or more).
            **metrics: Metric values of the epoch.
        """
        self.emit("epoch", epoch=epoch, **metrics)

    def item(self, summary: dict[str, Any]) -> None:
        """Report that one item of a batch was processed.

        Args:
            summary: What happened to the item; it needs a text ``item_id``.
        """
        self.emit("item", item=summary)

    def result(self, result: dict[str, Any]) -> None:
        """Report the result payload.

        Args:
            result: Result of the activity.
        """
        self.emit("result", result=result)

    def done(self) -> None:
        """Announce that the worker finished successfully."""
        self.emit("done")

    def error(self, message: str, **details: Any) -> None:  # noqa: ANN401
        """Report a failure.

        Args:
            message: Plain-language description of the failure.
            **details: Technical details.
        """
        self.emit("error", message=message, **details)


class Heartbeat:
    """Background thread that sends heartbeats, so slow steps are not mistaken for a hang."""

    def __init__(self, emitter: Emitter, interval: float = DEFAULT_HEARTBEAT_SECONDS) -> None:
        """Prepare the heartbeat.

        Args:
            emitter: Emitter used to send heartbeats.
            interval: Seconds between two heartbeats.
        """
        self._emitter = emitter
        self._interval = interval
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._run, name="worker-heartbeat", daemon=True)

    def start(self) -> None:
        """Start sending heartbeats and watching the server that started the worker."""
        parent_watch.start()
        self._thread.start()

    def stop(self) -> None:
        """Stop sending heartbeats and wait for the thread."""
        self._stop.set()
        if self._thread.is_alive():
            self._thread.join()

    def __enter__(self) -> Self:
        """Start the heartbeat.

        Returns:
            The heartbeat itself.
        """
        self.start()
        return self

    def __exit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        traceback: TracebackType | None,
    ) -> None:
        """Stop the heartbeat.

        Args:
            exc_type: Exception type, if any.
            exc: Exception, if any.
            traceback: Traceback, if any.
        """
        self.stop()

    def _run(self) -> None:
        """Send a heartbeat immediately, then every interval until stopped."""
        self._emitter.heartbeat()
        while not self._stop.wait(self._interval):
            self._emitter.heartbeat()
