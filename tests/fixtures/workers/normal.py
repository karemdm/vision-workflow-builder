"""Fake worker that runs to completion, with one garbage line in its output."""

import sys

from vision_workflow_builder.workers.emit import Emitter, Heartbeat, activity_dir_from_argv, read_spec


def main() -> int:
    """Emit a complete successful run.

    Returns:
        The exit code.
    """
    spec = read_spec(activity_dir_from_argv())
    emitter = Emitter(spec["activity"])
    emitter.hello(worker="normal")
    print("not a protocol line", flush=True)
    with Heartbeat(emitter, interval=float(spec.get("heartbeat", 0.1))):
        emitter.progress(0.5, "half")
        emitter.epoch(0, loss=0.25)
        emitter.result({"value": spec.get("value", 42)})
        emitter.done()
    return 0


if __name__ == "__main__":
    sys.exit(main())
