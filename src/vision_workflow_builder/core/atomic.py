"""Atomic file writes: a reader sees the old content or the new content, never a partial file."""

import contextlib
import os
import tempfile
from pathlib import Path


def atomic_write_bytes(path: Path, data: bytes) -> None:
    """Write bytes to a file atomically.

    The data goes to a temporary file in the same folder, is flushed to disk and then replaces
    the target with ``os.replace``.

    Args:
        path: Target file; missing parent folders are created.
        data: Content to write.
    """
    path.parent.mkdir(parents=True, exist_ok=True)
    descriptor, temporary_name = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.", suffix=".tmp")
    try:
        with os.fdopen(descriptor, "wb") as handle:
            handle.write(data)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temporary_name, path)
    except BaseException:
        with contextlib.suppress(OSError):
            os.unlink(temporary_name)
        raise


def atomic_write_text(path: Path, text: str, encoding: str = "utf-8") -> None:
    """Write text to a file atomically.

    Args:
        path: Target file; missing parent folders are created.
        text: Content to write (newlines are written as given).
        encoding: Text encoding.
    """
    atomic_write_bytes(path, text.encode(encoding))
