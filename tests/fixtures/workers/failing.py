"""Fake worker that reports an error and exits with a failure code."""

import sys

from vision_workflow_builder.workers.emit import Emitter, activity_dir_from_argv, read_spec


def main() -> int:
    """Emit an error.

    Returns:
        The exit code.
    """
    spec = read_spec(activity_dir_from_argv())
    emitter = Emitter(spec["activity"])
    emitter.hello(worker="failing")
    emitter.error("Something went wrong", code="fake_failure")
    return 1


if __name__ == "__main__":
    sys.exit(main())
