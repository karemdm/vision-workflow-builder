"""Tests for vision_workflow_builder.workers.emit."""

import io
import itertools
import json
import time
from pathlib import Path
from typing import Any

import pytest

from vision_workflow_builder.activities.protocol import MessageType, parse_line
from vision_workflow_builder.workers.emit import (
    Emitter,
    Heartbeat,
    activity_dir_from_argv,
    cancel_requested,
    read_params,
    read_spec,
)


class FakeMonotonic:
    """Monotonic clock controlled by the test."""

    def __init__(self) -> None:
        """Start at zero."""
        self.now = 0.0

    def __call__(self) -> float:
        """Return the current time.

        Returns:
            The time in seconds.
        """
        return self.now


def lines(stream: io.StringIO) -> list[dict[str, Any]]:
    """Decode the lines written to a stream.

    Args:
        stream: Stream written by an emitter.

    Returns:
        The decoded lines.
    """
    return [json.loads(text) for text in stream.getvalue().splitlines()]


def test_every_helper_writes_a_valid_protocol_line() -> None:
    """Lines written by the helpers are accepted by the server parser."""
    stream = io.StringIO()
    emitter = Emitter("a1", stream, clock=itertools.count(10).__next__)
    emitter.hello(worker="train")
    emitter.log("loading")
    emitter.warning("slow disk")
    emitter.progress(0.3, "loading")
    emitter.heartbeat()
    emitter.epoch(2, loss=0.5)
    emitter.item({"item_id": "i1"})
    emitter.result({"path": Path("x")})
    emitter.done()
    emitter.error("boom", code="oom")
    parsed = [parse_line(text, "a1") for text in stream.getvalue().splitlines()]
    assert [message.type for message in parsed] == list(MessageType)
    assert parsed[0].ts == 10
    assert parsed[7].payload["result"] == {"path": "x"}


def test_progress_is_rate_limited_and_clamped() -> None:
    """At most two progress lines per second, except the final one; values are clamped."""
    stream = io.StringIO()
    clock = FakeMonotonic()
    emitter = Emitter("a1", stream, monotonic=clock)
    assert emitter.progress(-1.0)
    assert not emitter.progress(0.2)
    assert emitter.progress(2.0)
    clock.now = 1.0
    assert emitter.progress(0.4)
    assert [item["progress"] for item in lines(stream)] == [0.0, 1.0, 0.4]


def test_heartbeat_thread_sends_until_stopped() -> None:
    """The heartbeat sends one beat at once and more while it runs."""
    stream = io.StringIO()
    with Heartbeat(Emitter("a1", stream), interval=0.01):
        time.sleep(0.1)
    count = len(lines(stream))
    time.sleep(0.05)
    assert count >= 2
    assert len(lines(stream)) == count
    assert {item["type"] for item in lines(stream)} == {"heartbeat"}


def test_stop_before_start_is_harmless() -> None:
    """Stopping a heartbeat that never started does nothing."""
    Heartbeat(Emitter("a1", io.StringIO())).stop()


def test_activity_folder_spec_and_cancel(tmp_path: Path) -> None:
    """The folder comes from argv, the spec is read and the cancel file is detected."""
    (tmp_path / "spec.json").write_text('{"activity": "a1", "epochs": 3}', encoding="utf-8")
    folder = activity_dir_from_argv(["worker.py", str(tmp_path)])
    assert read_spec(folder) == {"activity": "a1", "epochs": 3}
    assert not cancel_requested(folder)
    (tmp_path / "cancel").touch()
    assert cancel_requested(folder)


def test_missing_folder_argument_exits() -> None:
    """A worker started without a folder stops with a usage message."""
    with pytest.raises(SystemExit):
        activity_dir_from_argv(["worker.py"])


def test_default_stream_is_stdout(capsys: pytest.CaptureFixture[str]) -> None:
    """Without a stream, lines go to stdout."""
    Emitter("a1").done()
    assert json.loads(capsys.readouterr().out)["type"] == "done"


def test_read_params_merges_the_input_file(tmp_path: Path) -> None:
    """The large input file named by ``input_file`` is merged into the params and wins on conflicts."""
    (tmp_path / "input.json").write_text('{"items": [1], "n": 2}', encoding="utf-8")
    spec = {"params": {"input_file": "input.json", "n": 1, "keep": True}}
    assert read_params(tmp_path, spec) == {"items": [1], "n": 2, "keep": True}
    assert read_params(tmp_path, {"params": {"a": 1}}) == {"a": 1}
    assert read_params(tmp_path, {}) == {}


@pytest.mark.parametrize(
    ("name", "text", "error"),
    [
        ("input.json", "[1]", ValueError),
        ("input.json", "{", ValueError),
        ("../x.json", "{}", ValueError),
        ("missing.json", None, OSError),
    ],
)
def test_read_params_refuses_bad_input_files(
    tmp_path: Path, name: str, text: str | None, error: type[Exception]
) -> None:
    """A missing, malformed, non-object or outside input file raises instead of returning partial params."""
    folder = tmp_path / "act"
    folder.mkdir()
    if text is not None:
        (folder / name.removeprefix("../")).write_text(text, encoding="utf-8")
    with pytest.raises(error):
        read_params(folder, {"params": {"input_file": name}})
