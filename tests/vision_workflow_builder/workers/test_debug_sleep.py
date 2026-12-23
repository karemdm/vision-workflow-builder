"""Tests for vision_workflow_builder.workers.debug_sleep."""

import io
import json
from pathlib import Path
from typing import Any

import pytest

from vision_workflow_builder.activities.protocol import MessageType, parse_line
from vision_workflow_builder.workers import debug_sleep
from vision_workflow_builder.workers.debug_sleep import (
    DEFAULT_DELAY_SECONDS,
    DEFAULT_STEPS,
    MAX_DELAY_SECONDS,
    main,
    read_params,
    run,
    sleep_unless_cancelled,
)
from vision_workflow_builder.workers.emit import CANCEL_FILE_NAME, SPEC_FILE_NAME


def write_spec(folder: Path, params: dict[str, Any]) -> Path:
    """Write a spec for the worker.

    Args:
        folder: Activity folder.
        params: Worker parameters.

    Returns:
        The folder.
    """
    spec = {"activity": "a1", "kind": "debug.sleep", "params": params}
    (folder / SPEC_FILE_NAME).write_text(json.dumps(spec), encoding="utf-8")
    return folder


def message_types(output: str) -> list[MessageType]:
    """Parse the lines a worker wrote.

    Args:
        output: Captured stdout.

    Returns:
        The message types, heartbeats left out.
    """
    messages = [parse_line(line, "a1") for line in output.splitlines()]
    return [message.type for message in messages if message.type is not MessageType.HEARTBEAT]


def test_read_params_defaults_and_bounds() -> None:
    """Missing values use defaults; out-of-range values are clamped."""
    assert read_params({}) == (DEFAULT_STEPS, DEFAULT_DELAY_SECONDS, None)
    assert read_params({"params": {"steps": 0, "delay": 999, "fail_at": "2"}}) == (1, MAX_DELAY_SECONDS, 2)


def test_run_reports_progress_result_and_done(tmp_path: Path) -> None:
    """A full run says hello, reports the final progress, the result and done."""
    stream = io.StringIO()
    assert run(write_spec(tmp_path, {"steps": 2, "delay": 0}), stream) == 0
    types = message_types(stream.getvalue())
    assert types[0] is MessageType.HELLO and types[-2:] == [MessageType.RESULT, MessageType.DONE]
    assert MessageType.PROGRESS in types


def test_run_fails_at_requested_step(tmp_path: Path) -> None:
    """``fail_at`` makes the worker report an error and exit with 1."""
    stream = io.StringIO()
    assert run(write_spec(tmp_path, {"steps": 3, "delay": 0, "fail_at": 1}), stream) == 1
    assert message_types(stream.getvalue())[-1] is MessageType.ERROR


def test_run_stops_on_cancel(tmp_path: Path) -> None:
    """An existing cancel file stops the worker before the first step."""
    folder = write_spec(tmp_path, {"steps": 3, "delay": 5})
    (folder / CANCEL_FILE_NAME).touch()
    stream = io.StringIO()
    assert run(folder, stream) == 0
    assert message_types(stream.getvalue())[-1] is MessageType.LOG
    assert sleep_unless_cancelled(folder, 1.0) is True


def test_sleep_without_cancel_returns_false(tmp_path: Path) -> None:
    """Sleeping without a cancel file runs to its end."""
    assert sleep_unless_cancelled(tmp_path, 0.0) is False


def test_main_reads_the_folder_from_argv(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """``main`` runs the folder given as the last argument.

    Args:
        tmp_path: Temporary folder.
        monkeypatch: Pytest helper.
    """
    folder = write_spec(tmp_path, {"steps": 1, "delay": 0})
    seen: list[Path] = []
    monkeypatch.setattr(debug_sleep, "run", lambda activity_dir: seen.append(activity_dir) or 0)
    assert main(["worker", str(folder)]) == 0
    assert seen == [folder]
