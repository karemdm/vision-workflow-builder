"""Tests for vision_workflow_builder.core.logging."""

import json
import logging
import sys

from vision_workflow_builder.core.logging import HANDLER_MARK, LOGGER_NAME, JsonLinesFormatter, setup_logging


def make_record(*, with_exception: bool) -> logging.LogRecord:
    """Build a log record.

    Args:
        with_exception: Attach exception information.

    Returns:
        The record.
    """
    info = None
    if with_exception:
        try:
            raise ValueError("boom")
        except ValueError:
            info = sys.exc_info()
    return logging.LogRecord("name", logging.WARNING, __file__, 1, "hello %s", ("x",), info)


def test_json_formatter() -> None:
    """The formatter writes one JSON object, with the traceback when present."""
    formatter = JsonLinesFormatter()
    plain = json.loads(formatter.format(make_record(with_exception=False)))
    assert plain["message"] == "hello x"
    assert plain["level"] == "WARNING"
    failing = json.loads(formatter.format(make_record(with_exception=True)))
    assert "ValueError" in failing["exc_info"]


def test_setup_is_idempotent_and_selects_format() -> None:
    """Calling setup twice leaves one handler; JSON mode swaps the formatter."""
    setup_logging("debug")
    logger = setup_logging("INFO", json_lines=True)
    ours = [item for item in logger.handlers if getattr(item, HANDLER_MARK, False)]
    assert len(ours) == 1
    assert isinstance(ours[0].formatter, JsonLinesFormatter)
    assert logging.getLogger(LOGGER_NAME).level == logging.INFO
    setup_logging("INFO")
    assert not isinstance(logging.getLogger(LOGGER_NAME).handlers[-1].formatter, JsonLinesFormatter)
