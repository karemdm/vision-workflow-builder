"""Content-addressed blob store (SHA-256, two-level fan-out, atomic writes).

A blob is written to a temporary file and renamed into place, so its final name never holds partial content.
A single ``put`` flushes the file to disk before the rename. A batch (an import of thousands of files) writes
with ``durable=False`` and calls ``sync`` once at the end, before any database row references the blobs:
flushing each file costs tens of milliseconds and serialises the batch. ``sync`` flushes the fan-out folders
the batch touched (POSIX; Windows cannot open a folder and NTFS journals the renames). A blob damaged by a
power loss (its size differs from the content written again) is replaced by the next ``put`` of that content.
Batch writes follow karemdm/activelabel (Apache-2.0, ``images/ingest.py``): files written without a flush
each, the records committed in one go afterwards.
"""

import hashlib
import os
import re
import stat
import uuid
from collections.abc import Iterable, Iterator
from pathlib import Path
from typing import BinaryIO

from vision_workflow_builder.core.paths import to_long_path

CHUNK_SIZE = 1024 * 1024
HASH_PATTERN = re.compile(r"^[0-9a-f]{64}$")
TEMP_FOLDER = "_tmp"
SYNC_FOLDERS = os.name != "nt"
"""Whether ``sync`` can flush folders (POSIX); Windows cannot open a folder to flush it."""


class InvalidBlobHashError(ValueError):
    """Raised when a string is not a lowercase SHA-256 hex digest."""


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
        Path(to_long_path(root / TEMP_FOLDER)).mkdir(parents=True, exist_ok=True)

    def path_for(self, digest: str) -> Path:
        """Return the file path of a blob.

        Args:
            digest: SHA-256 hex digest.

        Returns:
            ``<root>/ab/cd/<digest>`` (the file may not exist).
        """
        validate_hash(digest)
        return self._root / digest[:2] / digest[2:4] / digest

    def put(self, data: bytes | BinaryIO, *, durable: bool = True) -> str:
        """Store bytes or a stream; identical content is stored once.

        Safe to call from several threads at once (each write has its own temporary file, and the rename is
        atomic).

        Args:
            data: Content as bytes or a readable binary stream.
            durable: Flush the file to disk before the rename; a batch passes ``False`` and calls ``sync``
                once before anything references its blobs.

        Returns:
            The SHA-256 hex digest of the content.
        """
        temp = Path(to_long_path(self._root / TEMP_FOLDER / uuid.uuid4().hex))
        hasher = hashlib.sha256()
        size = 0
        try:
            with temp.open("wb") as handle:
                for chunk in iter_chunks(data):
                    hasher.update(chunk)
                    handle.write(chunk)
                    size += len(chunk)
                if durable:
                    handle.flush()
                    os.fsync(handle.fileno())
            digest = hasher.hexdigest()
            target = Path(to_long_path(self.path_for(digest)))
            if not self.exists(digest, size):
                target.parent.mkdir(parents=True, exist_ok=True)
                try:
                    os.replace(temp, target)
                except PermissionError:
                    # Windows: another thread put the same content first and a reader holds it open.
                    if not self.exists(digest, size):
                        raise
            return digest
        finally:
            temp.unlink(missing_ok=True)

    def sync(self, digests: Iterable[str]) -> None:
        """Flush to disk the fan-out folders of blobs written with ``durable=False``.

        Call it once per batch, before the database references the blobs. A no-op on Windows.

        Args:
            digests: Digests of the blobs of the batch.
        """
        if not SYNC_FOLDERS:
            return
        folders = {self.path_for(digest).parent for digest in digests}
        for folder in sorted({*folders, *(folder.parent for folder in folders)}):
            descriptor = os.open(folder, os.O_RDONLY)
            try:
                os.fsync(descriptor)
            finally:
                os.close(descriptor)

    def open(self, digest: str) -> BinaryIO:
        """Open a blob for reading.

        Args:
            digest: SHA-256 hex digest.

        Returns:
            A binary file object; the caller closes it.
        """
        return Path(to_long_path(self.path_for(digest))).open("rb")

    def exists(self, digest: str, size: int | None = None) -> bool:
        """Tell whether a blob is stored (and whole, when its size is given).

        Args:
            digest: SHA-256 hex digest.
            size: Expected size in bytes; a blob of another size counts as missing (damaged).

        Returns:
            ``True`` when the blob file exists with the expected size.
        """
        try:
            stored = Path(to_long_path(self.path_for(digest))).stat()
        except OSError:
            return False
        return stat.S_ISREG(stored.st_mode) and (size is None or stored.st_size == size)

    def delete(self, digest: str) -> bool:
        """Delete a blob and prune its empty fan-out folders.

        Args:
            digest: SHA-256 hex digest.

        Returns:
            ``True`` when a blob was removed.
        """
        target = Path(to_long_path(self.path_for(digest)))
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
