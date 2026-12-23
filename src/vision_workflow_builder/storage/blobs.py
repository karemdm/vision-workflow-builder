"""Content-addressed blob store (SHA-256, two-level fan-out, atomic writes)."""

import hashlib
import os
import re
import uuid
from collections.abc import Iterator
from pathlib import Path
from typing import BinaryIO

CHUNK_SIZE = 1024 * 1024
HASH_PATTERN = re.compile(r"^[0-9a-f]{64}$")
EXTENDED_PREFIX = "\\\\?\\"
EXTENDED_UNC_PREFIX = "\\\\?\\UNC\\"
TEMP_FOLDER = "_tmp"


class InvalidBlobHashError(ValueError):
    """Raised when a string is not a lowercase SHA-256 hex digest."""


def to_extended_path(path: Path, windows: bool | None = None) -> Path:
    """Return a path that bypasses the Windows 260-character limit.

    Args:
        path: Path to convert.
        windows: Force or disable the Windows behaviour (defaults to the running OS).

    Returns:
        The absolute path, prefixed with the extended-length marker on Windows; unchanged elsewhere.
    """
    is_windows = os.name == "nt" if windows is None else windows
    if not is_windows:
        return path
    text = str(path.resolve())
    if text.startswith(EXTENDED_PREFIX):
        return Path(text)
    if text.startswith("\\\\"):
        return Path(EXTENDED_UNC_PREFIX + text[2:])
    return Path(EXTENDED_PREFIX + text)


def validate_hash(digest: str) -> str:
    """Check that a string is a SHA-256 hex digest.

    Args:
        digest: Candidate digest.

    Returns:
        The same digest.

    Raises:
        InvalidBlobHashError: If it is not 64 lowercase hex characters (also blocks path traversal).
    """
    if not HASH_PATTERN.match(digest):
        raise InvalidBlobHashError(f"not a sha256 digest: {digest!r}")
    return digest


def iter_chunks(data: bytes | BinaryIO) -> Iterator[bytes]:
    """Yield content in chunks.

    Args:
        data: Bytes or a readable binary stream.

    Yields:
        Non-empty byte chunks.
    """
    if isinstance(data, bytes):
        for start in range(0, len(data), CHUNK_SIZE):
            yield data[start : start + CHUNK_SIZE]
        return
    while chunk := data.read(CHUNK_SIZE):
        yield chunk


class BlobStore:
    """Stores immutable blobs under ``<root>/ab/cd/<sha256>``."""

    def __init__(self, root: Path) -> None:
        """Create the store and its folders.

        Args:
            root: Folder that holds the blobs.
        """
        self._root = root
        to_extended_path(root / TEMP_FOLDER).mkdir(parents=True, exist_ok=True)

    def path_for(self, digest: str) -> Path:
        """Return the file path of a blob.

        Args:
            digest: SHA-256 hex digest.

        Returns:
            ``<root>/ab/cd/<digest>`` (the file may not exist).
        """
        validate_hash(digest)
        return self._root / digest[:2] / digest[2:4] / digest

    def put(self, data: bytes | BinaryIO) -> str:
        """Store bytes or a stream; identical content is stored once.

        Args:
            data: Content as bytes or a readable binary stream.

        Returns:
            The SHA-256 hex digest of the content.
        """
        temp = to_extended_path(self._root / TEMP_FOLDER / uuid.uuid4().hex)
        hasher = hashlib.sha256()
        try:
            with temp.open("wb") as handle:
                for chunk in iter_chunks(data):
                    hasher.update(chunk)
                    handle.write(chunk)
                handle.flush()
                os.fsync(handle.fileno())
            digest = hasher.hexdigest()
            target = to_extended_path(self.path_for(digest))
            if not target.exists():
                target.parent.mkdir(parents=True, exist_ok=True)
                os.replace(temp, target)
            return digest
        finally:
            temp.unlink(missing_ok=True)

    def open(self, digest: str) -> BinaryIO:
        """Open a blob for reading.

        Args:
            digest: SHA-256 hex digest.

        Returns:
            A binary file object; the caller closes it.
        """
        return to_extended_path(self.path_for(digest)).open("rb")

    def exists(self, digest: str) -> bool:
        """Tell whether a blob is stored.

        Args:
            digest: SHA-256 hex digest.

        Returns:
            ``True`` when the blob file exists.
        """
        return to_extended_path(self.path_for(digest)).is_file()

    def delete(self, digest: str) -> bool:
        """Delete a blob and prune its empty fan-out folders.

        Args:
            digest: SHA-256 hex digest.

        Returns:
            ``True`` when a blob was removed.
        """
        target = to_extended_path(self.path_for(digest))
        if not target.is_file():
            return False
        target.unlink()
        for folder in (target.parent, target.parent.parent):
            try:
                folder.rmdir()
            except OSError:
                break
        return True

    def verify(self, digest: str) -> bool:
        """Re-hash a blob and compare it with its name.

        Args:
            digest: SHA-256 hex digest.

        Returns:
            ``True`` when the blob exists and its content matches the digest.
        """
        if not self.exists(digest):
            return False
        hasher = hashlib.sha256()
        with self.open(digest) as handle:
            for chunk in iter_chunks(handle):
                hasher.update(chunk)
        return hasher.hexdigest() == digest
