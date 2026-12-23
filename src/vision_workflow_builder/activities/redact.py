"""Hide secrets in worker text and read the end of a worker's stderr log.

Worker messages, error details and stderr lines reach the event stream and the database, so tokens
that a library printed are masked first. Out-of-memory failures are recognised from exception names
or log lines so the UI can explain them.

Adapted from karemdm/continuous-learning (Apache-2.0).
"""

import re
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any

MASK = "***"
DEFAULT_TAIL_LINES = 40
SECRET_WORDS = r"(?:password|passwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|credentials?)"  # noqa: S105 - a pattern, not a password
SECRET_KEY = re.compile(rf"(?i){SECRET_WORDS}|^authorization$")
SECRET_PATTERNS: tuple[tuple[re.Pattern[str], str], ...] = (
    (
        re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----.*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)", re.DOTALL),
        f"-----PRIVATE KEY {MASK}-----",
    ),
    (re.compile(r"\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}"), f"jwt_{MASK}"),
    (re.compile(r"\bhf_[A-Za-z0-9]{8,}"), f"hf_{MASK}"),
    (re.compile(r"\bgh[pousr]_[A-Za-z0-9]{16,}"), f"gh_{MASK}"),
    (re.compile(r"\bgithub_pat_[A-Za-z0-9_]{16,}"), f"github_pat_{MASK}"),
    (re.compile(r"\bsk-[A-Za-z0-9_-]{16,}"), f"sk-{MASK}"),
    (re.compile(r"\b[rs]k_(?:live|test)_[A-Za-z0-9]{16,}"), f"sk_{MASK}"),
    (re.compile(r"\bxox[abprs]-[A-Za-z0-9-]{8,}"), f"xox-{MASK}"),
    (re.compile(r"\bAIza[0-9A-Za-z_-]{30,}"), f"AIza{MASK}"),
    (re.compile(r"\bAKIA[0-9A-Z]{16}\b"), f"AKIA{MASK}"),
    (re.compile(r"(?i)\b([a-z][a-z0-9+.-]*://[^\s:/@]+:)[^\s@/]+@"), rf"\g<1>{MASK}@"),
    (
        re.compile(r"(?i)\b(authorization[\"']?\s*[=:]\s*[\"']?(?:basic|bearer|token)?\s*)[^\s\"',;]+"),
        rf"\g<1>{MASK}",
    ),
    (re.compile(r"(?i)\b(bearer\s+)[A-Za-z0-9._~+/=-]{16,}"), rf"\g<1>{MASK}"),
    (
        re.compile(
            rf"(?i)(?<![A-Za-z0-9])([\w.-]*{SECRET_WORDS}[\w.-]*[\"']?\s*[=:]\s*)(\"[^\"]*\"|'[^']*'|[^\s,;&\"']+)"
        ),
        rf"\g<1>{MASK}",
    ),
)
OUT_OF_MEMORY = re.compile(r"\b(?:MemoryError|OutOfMemoryError)\b|out of memory", re.IGNORECASE)


def mask_secrets(text: str) -> str:
    """Replace tokens and passwords in a text with a mask.

    Args:
        text: Text written by a worker.

    Returns:
        The text with every recognised secret masked.
    """
    for pattern, replacement in SECRET_PATTERNS:
        text = pattern.sub(replacement, text)
    return text


def mask_value(value: Any) -> Any:  # noqa: ANN401 - any JSON value
    """Mask secrets in every text inside a JSON value.

    Args:
        value: Decoded JSON value (text, number, list, object...).

    Returns:
        A copy of the value with secrets masked in its texts; a text under a key that names a secret
        (``api_key``, ``password``...) is masked whole.
    """
    if isinstance(value, str):
        return mask_secrets(value)
    if isinstance(value, Mapping):
        return {
            key: MASK if isinstance(item, str) and SECRET_KEY.search(str(key)) else mask_value(item)
            for key, item in value.items()
        }
    if isinstance(value, Sequence) and not isinstance(value, bytes | bytearray):
        return [mask_value(item) for item in value]
    return value


def log_tail(path: Path, lines: int = DEFAULT_TAIL_LINES) -> str:
    """Read the last lines of a worker log, secrets masked.

    Args:
        path: Log file.
        lines: How many lines to keep.

    Returns:
        The last lines joined by newlines; empty when the file cannot be read.
    """
    try:
        text = path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return ""
    return mask_secrets("\n".join(text.splitlines()[-lines:]))


def out_of_memory(*texts: str) -> bool:
    """Tell whether an exception name or a log says the worker ran out of memory.

    Args:
        *texts: Exception names, messages or log lines.

    Returns:
        ``True`` for ``MemoryError``, ``OutOfMemoryError`` or a text saying "out of memory".
    """
    return any(OUT_OF_MEMORY.search(text) for text in texts)
