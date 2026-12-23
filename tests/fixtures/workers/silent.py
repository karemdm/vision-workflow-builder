"""Fake worker that says hello and then never writes again."""

import sys
import time

from vision_workflow_builder.workers.emit import Emitter, activity_dir_from_argv, read_spec


def main() -> int:
    """Hang without heartbeats.

    Returns:
        The exit code (never reached in tests).
    """
    emitter = Emitter(read_spec(activity_dir_from_argv())["activity"])
    emitter.hello(worker="silent")
    time.sleep(60)
    return 0


if __name__ == "__main__":
    sys.exit(main())
