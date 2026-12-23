"""Fake worker that polls the cancel file and stops cleanly when it appears."""

import sys
import time

from vision_workflow_builder.workers.emit import (
    Emitter,
    Heartbeat,
    activity_dir_from_argv,
    cancel_requested,
    read_spec,
)


def main() -> int:
    """Loop until cancelled.

    Returns:
        The exit code.
    """
    activity_dir = activity_dir_from_argv()
    emitter = Emitter(read_spec(activity_dir)["activity"])
    emitter.hello(worker="cooperative")
    with Heartbeat(emitter, interval=0.1):
        while not cancel_requested(activity_dir):
            time.sleep(0.02)
    emitter.log("stopped after cancel")
    return 0


if __name__ == "__main__":
    sys.exit(main())
