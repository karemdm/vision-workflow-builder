"""Fake worker that starts a child process and ignores the cancel file."""

import subprocess
import sys
import time

from vision_workflow_builder.workers.emit import Emitter, Heartbeat, activity_dir_from_argv, read_spec

CHILD_CODE = "import time; time.sleep(60)"


def main() -> int:
    """Run forever with a heartbeat, keeping a sleeping child process.

    Returns:
        The exit code (never reached in tests).
    """
    emitter = Emitter(read_spec(activity_dir_from_argv())["activity"])
    child = subprocess.Popen([sys.executable, "-c", CHILD_CODE])
    emitter.hello(worker="ignores_cancel", child=child.pid)
    with Heartbeat(emitter, interval=0.1):
        time.sleep(60)
    return 0


if __name__ == "__main__":
    sys.exit(main())
