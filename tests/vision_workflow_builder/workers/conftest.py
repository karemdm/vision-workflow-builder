"""Share the synthetic video fixture of the media tests and helpers that run the import worker."""

import io
import json
from pathlib import Path
from typing import Any

from tests.vision_workflow_builder.media.conftest import make_video

from vision_workflow_builder.activities.protocol import MessageType, WorkerMessage, parse_line
from vision_workflow_builder.workers import import_data
from vision_workflow_builder.workers.emit import SPEC_FILE_NAME

ACTIVITY_ID = "a" * 32


def run_import_worker(activity_dir: Path, params: dict[str, Any]) -> tuple[int, list[WorkerMessage]]:
    """Write a spec, run the worker and parse its output.

    Args:
        activity_dir: Activity folder (created when missing).
        params: Worker parameters.

    Returns:
        The exit code and the messages, heartbeats left out.
    """
    activity_dir.mkdir(parents=True, exist_ok=True)
    spec = {"activity": ACTIVITY_ID, "kind": "data.import", "params": params}
    (activity_dir / SPEC_FILE_NAME).write_text(json.dumps(spec), encoding="utf-8")
    stream = io.StringIO()
    code = import_data.run(activity_dir, stream)
    messages = [parse_line(line, ACTIVITY_ID) for line in stream.getvalue().splitlines()]
    return code, [message for message in messages if message.type is not MessageType.HEARTBEAT]


def result_of(messages: list[WorkerMessage]) -> dict[str, Any]:
    """Return the payload of the ``result`` message.

    Args:
        messages: Parsed worker messages.

    Returns:
        The result payload.
    """
    return next(message.payload["result"] for message in messages if message.type is MessageType.RESULT)


def types_of(messages: list[WorkerMessage]) -> list[MessageType]:
    """List the message types in order.

    Args:
        messages: Parsed worker messages.

    Returns:
        The types.
    """
    return [message.type for message in messages]


__all__ = ["make_video"]
