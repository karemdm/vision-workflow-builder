"""Safe path handling: joins that cannot escape a base folder and Windows long-path support."""

import ntpath
import os
import re
from pathlib import Path, PurePosixPath, PureWindowsPath

from vision_workflow_builder.core.errors import AppError

LONG_PATH_PREFIX = "\\\\?\\"
LONG_UNC_PREFIX = "\\\\?\\UNC\\"
LONG_PATH_THRESHOLD = 240
SEPARATORS = re.compile(r"[\\/]")


def _reject(part: str) -> AppError:
    """Build the error used for every unsafe path part.

    Args:
        part: The offending path part.

    Returns:
        An ``AppError`` with code ``path_unsafe``.
    """
    return AppError("path_unsafe", {"part": part}, "The path escapes the allowed folder")


def check_relative_part(part: str) -> None:
    """Refuse a path part that is absolute, has a drive, uses ``..`` or contains forbidden characters.

    Args:
        part: Relative path text, with slash or backslash separators.

    Raises:
        AppError: With code ``path_unsafe`` when the part is not a plain relative path.
    """
    windows = PureWindowsPath(part)
    if not part or "\x00" in part or ":" in part:
        raise _reject(part)
    if windows.drive or windows.root or PurePosixPath(part).is_absolute():
        raise _reject(part)
    if ".." in SEPARATORS.split(part):
        raise _reject(part)


def safe_join(base: Path, *parts: str) -> Path:
    """Join relative parts to a base folder, refusing anything that leaves it.

    Args:
        base: Base folder.
        *parts: Relative path parts (no traversal, absolute or drive paths).

    Returns:
        The resolved path, always inside the resolved base.

    Raises:
        AppError: With code ``path_unsafe`` when a part is unsafe or a symlink leads outside.
    """
    root = base.resolve()
    candidate = root
    for part in parts:
        check_relative_part(part)
        candidate = candidate.joinpath(*[piece for piece in SEPARATORS.split(part) if piece])
    resolved = candidate.resolve()
    if not resolved.is_relative_to(root):
        raise _reject(str(candidate))
    return resolved


def to_long_path(path: str | os.PathLike[str], *, windows: bool | None = None) -> str:
    """Return a path usable beyond the 260-character Windows limit.

    Args:
        path: File or folder path.
        windows: Force Windows (``True``) or other (``False``) behaviour; ``None`` detects the OS.

    Returns:
        On Windows, an absolute path with the extended-length prefix when it is long; otherwise the
        path unchanged.
    """
    text = os.fspath(path)
    is_windows = os.name == "nt" if windows is None else windows
    if not is_windows or text.startswith(LONG_PATH_PREFIX):
        return text
    absolute = ntpath.abspath(text)
    if len(absolute) < LONG_PATH_THRESHOLD:
        return text
    if absolute.startswith("\\\\"):
        return LONG_UNC_PREFIX + absolute[2:]
    return LONG_PATH_PREFIX + absolute
