"""Worker protocol: one JSON object per stdout line, ``{v, type, ts, activity, ...}``.

Workers write the lines with ``vision_workflow_builder.workers.emit``; the server parses them here.
Anything that is not a valid message is rejected with a ``ProtocolError`` and never crashes the reader.
"""

import json
import math
from dataclasses import dataclass, field
from enum import StrEnum
from typing import Any, TypeGuard

from vision_workflow_builder.activities.errors import ProtocolError

PROTOCOL_VERSION = 1
MAX_LINE_CHARACTERS = 1_000_000
ENVELOPE_FIELDS = frozenset({"v", "type", "ts", "activity"})


class MessageType(StrEnum):
    """Kinds of worker messages."""

    HELLO = "hello"
    LOG = "log"
    WARNING = "warning"
    PROGRESS = "progress"
    HEARTBEAT = "heartbeat"
    EPOCH = "epoch"
    ITEM = "item"
    RESULT = "result"
    DONE = "done"
    ERROR = "error"


MESSAGE_FIELD_TYPES = frozenset({MessageType.LOG, MessageType.WARNING, MessageType.ERROR})


@dataclass(frozen=True)
class WorkerMessage:
    """A validated worker message.

    Attributes:
        version: Protocol version.
        type: Kind of message.
        ts: Unix time (seconds) when the worker wrote it.
        activity: Identifier of the activity the worker runs.
        payload: Every other field of the line.
    """

    version: int
    type: MessageType
    ts: float
    activity: str
    payload: dict[str, Any] = field(default_factory=dict)


def is_number(value: object) -> TypeGuard[int | float]:
    """Tell whether a JSON value is a finite number (booleans excluded).

    Args:
        value: Decoded JSON value.

    Returns:
        ``True`` for finite ints and floats.
    """
    return isinstance(value, int | float) and not isinstance(value, bool) and math.isfinite(value)


def decode_object(line: str) -> dict[str, Any]:
    """Decode a line into a JSON object.

    Args:
        line: Raw stdout line.

    Returns:
        The decoded object.

    Raises:
        ProtocolError: When the line is too long, not JSON or not an object.
    """
    if len(line) > MAX_LINE_CHARACTERS:
        raise ProtocolError(f"line longer than {MAX_LINE_CHARACTERS} characters")
    try:
        decoded = json.loads(line)
    except (json.JSONDecodeError, RecursionError) as error:
        raise ProtocolError("line is not valid JSON") from error
    if not isinstance(decoded, dict):
        raise ProtocolError("line is not a JSON object")
    return decoded


def validate_payload(message_type: MessageType, payload: dict[str, Any]) -> None:
    """Check the fields each message type requires.

    Args:
        message_type: Kind of message.
        payload: Fields other than the envelope.

    Raises:
        ProtocolError: When a required field is missing or has the wrong type.
    """
    if message_type in MESSAGE_FIELD_TYPES and not isinstance(payload.get("message"), str):
        raise ProtocolError(f"{message_type} needs a text 'message'")
    if message_type is MessageType.PROGRESS:
        progress = payload.get("progress")
        if not is_number(progress) or not 0.0 <= float(progress) <= 1.0:
            raise ProtocolError("progress needs a number 'progress' between 0 and 1")
    if message_type is MessageType.EPOCH:
        epoch = payload.get("epoch")
        if not isinstance(epoch, int) or isinstance(epoch, bool) or epoch < 0:
            raise ProtocolError("epoch needs a non-negative integer 'epoch'")
    if message_type is MessageType.ITEM:
        summary = payload.get("item")
        if not isinstance(summary, dict) or not isinstance(summary.get("item_id"), str):
            raise ProtocolError("item needs an object 'item' with a text 'item_id'")
    if message_type is MessageType.RESULT and not isinstance(payload.get("result"), dict):
        raise ProtocolError("result needs an object 'result'")


def parse_line(line: str, expected_activity: str | None = None) -> WorkerMessage:
    """Parse and validate one worker stdout line.

    Args:
        line: Raw line, with or without its line ending.
        expected_activity: Identifier the message must carry, or ``None`` to accept any.

    Returns:
        The validated message.

    Raises:
        ProtocolError: When the line does not follow the protocol.
    """
    decoded = decode_object(line.strip())
    version = decoded.get("v")
    if version != PROTOCOL_VERSION or isinstance(version, bool):
        raise ProtocolError(f"unsupported protocol version {version!r}")
    try:
        message_type = MessageType(decoded.get("type", ""))
    except ValueError as error:
        raise ProtocolError(f"unknown message type {decoded.get('type')!r}") from error
    ts = decoded.get("ts")
    if not is_number(ts):
        raise ProtocolError("'ts' must be a number")
    activity = decoded.get("activity")
    if not isinstance(activity, str) or not activity:
        raise ProtocolError("'activity' must be a non-empty text")
    if expected_activity is not None and activity != expected_activity:
        raise ProtocolError(f"message for activity {activity!r}, expected {expected_activity!r}")
    payload = {key: value for key, value in decoded.items() if key not in ENVELOPE_FIELDS}
    validate_payload(message_type, payload)
    return WorkerMessage(PROTOCOL_VERSION, message_type, float(ts), activity, payload)


def try_parse_line(line: str, expected_activity: str | None = None) -> WorkerMessage | None:
    """Parse a worker stdout line, returning ``None`` instead of raising.

    Args:
        line: Raw line.
        expected_activity: Identifier the message must carry, or ``None`` to accept any.

    Returns:
        The validated message, or ``None`` when the line is not a valid message.
    """
    try:
        return parse_line(line, expected_activity)
    except ProtocolError:
        return None
