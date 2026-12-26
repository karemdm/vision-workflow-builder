"""Tests for vision_workflow_builder.activities.protocol."""

import json
from typing import Any

import pytest

from vision_workflow_builder.activities.errors import ProtocolError
from vision_workflow_builder.activities.protocol import (
    MAX_LINE_CHARACTERS,
    MessageType,
    is_number,
    parse_line,
    try_parse_line,
)


def line(**fields: Any) -> str:
    """Build a protocol line with a valid envelope.

    Args:
        **fields: Fields to add or override.

    Returns:
        The JSON line.
    """
    return json.dumps({"v": 1, "type": "heartbeat", "ts": 1.5, "activity": "a1"} | fields) + "\n"


@pytest.mark.parametrize(
    "fields",
    [
        {"type": "hello", "worker": "train"},
        {"type": "log", "message": "x"},
        {"type": "warning", "message": "x"},
        {"type": "progress", "progress": 0.5},
        {"type": "progress", "progress": 1},
        {"type": "heartbeat"},
        {"type": "epoch", "epoch": 3, "loss": 0.1},
        {"type": "item", "item": {"item_id": "i1", "status": "done"}},
        {"type": "result", "result": {"map": 0.5}},
        {"type": "done"},
        {"type": "error", "message": "boom", "code": "x"},
    ],
)
def test_valid_messages_are_parsed(fields: dict[str, Any]) -> None:
    """Every message type with its required fields is accepted."""
    message = parse_line(line(**fields), "a1")
    assert message.type is MessageType(fields["type"])
    assert (message.version, message.ts, message.activity) == (1, 1.5, "a1")
    assert "type" not in message.payload
    assert all(message.payload[key] == value for key, value in fields.items() if key != "type")


@pytest.mark.parametrize(
    "raw",
    [
        "",
        "not json",
        "[1, 2]",
        line(v=2),
        line(v=True),
        line(type="unknown"),
        line(type=["log"]),
        line(ts="now"),
        line(ts=True),
        line(activity=""),
        line(activity=7),
        line(activity="other"),
        line(type="log"),
        line(type="progress", progress=1.5),
        line(type="progress", progress=False),
        line(type="epoch", epoch=-1),
        line(type="epoch", epoch=1.5),
        line(type="item"),
        line(type="item", item={"status": "done"}),
        line(type="item", item="i1"),
        line(type="result", result=[1]),
        line(type="error"),
    ],
)
def test_malformed_lines_are_rejected(raw: str) -> None:
    """Malformed lines raise a protocol error, and the safe parser returns None."""
    with pytest.raises(ProtocolError):
        parse_line(raw, "a1")
    assert try_parse_line(raw, "a1") is None


@pytest.mark.parametrize("size", [100_000, MAX_LINE_CHARACTERS + 1])
def test_huge_or_deep_lines_are_rejected(size: int) -> None:
    """Over-long and deeply nested lines are rejected without crashing."""
    for raw in ("[" * size, "x" * size):
        assert try_parse_line(raw) is None


def test_any_activity_is_accepted_without_expectation() -> None:
    """Without an expected activity, any non-empty identifier passes."""
    message = try_parse_line(line(activity="other"))
    assert message is not None and message.activity == "other"


@pytest.mark.parametrize(
    ("value", "expected"), [(1, True), (0.5, True), (True, False), (float("nan"), False)]
)
def test_is_number(value: object, expected: bool) -> None:
    """Booleans and non-finite values are not numbers."""
    assert is_number(value) is expected
