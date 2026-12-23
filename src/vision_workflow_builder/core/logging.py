"""Logging setup with an optional JSON-lines format."""

import json
import logging
import sys
from datetime import UTC, datetime

LOGGER_NAME = "vision_workflow_builder"
HANDLER_MARK = "_vwb_handler"


class JsonLinesFormatter(logging.Formatter):
    """Format each record as one JSON object per line."""

    def format(self, record: logging.LogRecord) -> str:
        """Format a record.

        Args:
            record: The log record.

        Returns:
            A JSON object as text, with ``exc_info`` rendered when present.
        """
        payload: dict[str, str] = {
            "ts": datetime.fromtimestamp(record.created, UTC).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
        }
        if record.exc_info:
            payload["exc_info"] = self.formatException(record.exc_info)
        return json.dumps(payload, ensure_ascii=False)


def setup_logging(level: str = "INFO", *, json_lines: bool = False) -> logging.Logger:
    """Configure the application logger; calling it again replaces its handler.

    Args:
        level: Level name such as ``INFO`` or ``DEBUG``.
        json_lines: Write JSON lines instead of plain text.

    Returns:
        The configured application logger.
    """
    logger = logging.getLogger(LOGGER_NAME)
    for handler in [item for item in logger.handlers if getattr(item, HANDLER_MARK, False)]:
        logger.removeHandler(handler)
    handler = logging.StreamHandler(sys.stderr)
    setattr(handler, HANDLER_MARK, True)
    formatter: logging.Formatter = (
        JsonLinesFormatter()
        if json_lines
        else logging.Formatter("%(asctime)s %(levelname)s %(name)s: %(message)s")
    )
    handler.setFormatter(formatter)
    logger.addHandler(handler)
    logger.setLevel(level.upper())
    return logger
