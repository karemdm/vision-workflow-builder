"""Harmless built-in worker ``debug.sleep``: sleeps for a number of steps and reports progress.

Used to test the activity queue end to end. Parameters (``spec.json`` → ``params``): ``steps``
(default 5), ``delay`` seconds per step (default 0.1) and ``fail_at``, a step at which it reports an
error instead of finishing. It polls the cancel file while it sleeps and stops cleanly when it appears.
"""

import sys
import time
from collections.abc import Sequence
from pathlib import Path
from typing import Any, TextIO

from vision_workflow_builder.workers.emit import (
    Emitter,
    Heartbeat,
    activity_dir_from_argv,
    cancel_requested,
    read_spec,
)

DEFAULT_STEPS = 5
DEFAULT_DELAY_SECONDS = 0.1
MAX_STEPS = 100_000
MAX_DELAY_SECONDS = 60.0
POLL_SECONDS = 0.02
HEARTBEAT_SECONDS = 1.0


def read_params(spec: dict[str, Any]) -> tuple[int, float, int | None]:
    """Read and bound the parameters of the worker.

    Args:
        spec: Decoded ``spec.json``.

    Returns:
        The number of steps, the delay per step and the failing step (or ``None``).
    """
    params = spec.get("params") or {}
    steps = min(max(int(params.get("steps", DEFAULT_STEPS)), 1), MAX_STEPS)
    delay = min(max(float(params.get("delay", DEFAULT_DELAY_SECONDS)), 0.0), MAX_DELAY_SECONDS)
    fail_at = params.get("fail_at")
    return steps, delay, None if fail_at is None else int(fail_at)


def sleep_unless_cancelled(activity_dir: Path, seconds: float) -> bool:
    """Sleep, waking up early when the cancel file appears.

    Args:
        activity_dir: Activity folder.
        seconds: How long to sleep.

    Returns:
        ``True`` when a cancel was requested.
    """
    deadline = time.monotonic() + seconds
    while not cancel_requested(activity_dir):
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            return False
        time.sleep(min(POLL_SECONDS, remaining))
    return True


def run(activity_dir: Path, stream: TextIO | None = None) -> int:
    """Run the steps of the worker.

    Args:
        activity_dir: Activity folder holding ``spec.json``.
        stream: Output stream; defaults to standard output.

    Returns:
        The exit code: 0 when done or cancelled, 1 after a reported error.
    """
    spec = read_spec(activity_dir)
    steps, delay, fail_at = read_params(spec)
    emitter = Emitter(spec["activity"], stream)
    emitter.hello(worker="debug.sleep", steps=steps)
    with Heartbeat(emitter, interval=HEARTBEAT_SECONDS):
        for step in range(steps):
            if step == fail_at:
                emitter.error(f"Failed at step {step} as requested", step=step)
                return 1
            if sleep_unless_cancelled(activity_dir, delay):
                emitter.log(f"Cancelled at step {step}")
                return 0
            emitter.progress((step + 1) / steps, f"Step {step + 1} of {steps}")
        emitter.result({"steps": steps})
        emitter.done()
    return 0


def main(argv: Sequence[str] | None = None) -> int:
    """Run the worker from the command line.

    Args:
        argv: Command-line arguments; the last one is the activity folder.

    Returns:
        The exit code.
    """
    return run(activity_dir_from_argv(argv))


if __name__ == "__main__":
    sys.exit(main())
