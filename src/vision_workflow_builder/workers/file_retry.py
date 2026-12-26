"""Short bounded retries for files that another process holds open for a moment.

On Windows a reader that has a file open makes ``os.replace`` over it raise ``PermissionError``, and a
file that is being replaced can make a read raise it too. The worker rewrites ``results/index.jsonl`` on
resume while the server may be reading it, so both sides wait the lock out instead of failing. This is
kept in ``workers`` (not ``core``) because workers may only import the pure ``media`` and ``workflow``
libraries (``tests/rules/test_layers.py``).
"""

import os
import time
from pathlib import Path

RETRY_ATTEMPTS = 6
RETRY_FIRST_DELAY = 0.01


def replace_with_retry(source: str | Path, target: str | Path, delay: float = RETRY_FIRST_DELAY) -> None:
    """Replace a file with ``os.replace``, retrying briefly when it is held open.

    The replace is tried again a few times with a doubling pause (about 0.3 s in all with the
    defaults); the last error is raised when the file stays locked.

    Args:
        source: File to move.
        target: File to replace.
        delay: Pause before the first retry, in seconds; it doubles after each failure.

    Raises:
        PermissionError: When the target is still locked after the last attempt.
    """
    for attempt in range(RETRY_ATTEMPTS):
        try:
            os.replace(source, target)
        except PermissionError:
            if attempt == RETRY_ATTEMPTS - 1:
                raise
            time.sleep(delay * 2**attempt)
        else:
            return


def read_text_with_retry(path: Path, encoding: str = "utf-8", delay: float = RETRY_FIRST_DELAY) -> str:
    """Read a text file, retrying briefly on ``PermissionError`` (the file is being replaced).

    Other ``OSError`` kinds (a missing file, for one) are raised at once.

    Args:
        path: File to read.
        encoding: Text encoding.
        delay: Pause before the first retry, in seconds; it doubles after each failure.

    Returns:
        The content.

    Raises:
        PermissionError: When the file stays locked after the last attempt.
    """
    for attempt in range(RETRY_ATTEMPTS - 1):
        try:
            return path.read_text(encoding=encoding)
        except PermissionError:
            time.sleep(delay * 2**attempt)
    return path.read_text(encoding=encoding)
