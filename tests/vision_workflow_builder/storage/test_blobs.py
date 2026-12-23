import hashlib
import io
from pathlib import Path

import pytest

from vision_workflow_builder.storage.blobs import (
    CHUNK_SIZE,
    BlobStore,
    InvalidBlobHashError,
    to_extended_path,
    validate_hash,
)


def test_put_open_exists_delete(tmp_path: Path) -> None:
    """Round trip with fan-out layout, deduplication and pruning."""
    store = BlobStore(tmp_path / "blobs")
    digest = store.put(b"hello")
    assert digest == hashlib.sha256(b"hello").hexdigest()
    assert store.put(b"hello") == digest
    assert store.path_for(digest) == tmp_path / "blobs" / digest[:2] / digest[2:4] / digest
    assert store.exists(digest)
    with store.open(digest) as handle:
        assert handle.read() == b"hello"
    assert store.verify(digest)
    assert store.delete(digest)
    assert not store.exists(digest)
    assert not store.delete(digest)
    assert not (tmp_path / "blobs" / digest[:2]).exists()
    assert list((tmp_path / "blobs" / "_tmp").iterdir()) == []


def test_put_stream_larger_than_a_chunk(tmp_path: Path) -> None:
    """Streams are hashed and written chunk by chunk."""
    data = b"x" * (CHUNK_SIZE * 2 + 5)
    store = BlobStore(tmp_path)
    assert store.put(io.BytesIO(data)) == hashlib.sha256(data).hexdigest()
    assert store.put(b"") == hashlib.sha256(b"").hexdigest()


def test_verify_detects_corruption_and_missing(tmp_path: Path) -> None:
    """A modified blob fails verification."""
    store = BlobStore(tmp_path)
    digest = store.put(b"data")
    assert not store.verify("0" * 64)
    store.path_for(digest).write_bytes(b"tampered")
    assert not store.verify(digest)


def test_invalid_hash_is_rejected(tmp_path: Path) -> None:
    """Anything but 64 lowercase hex characters is refused, including traversal."""
    store = BlobStore(tmp_path)
    for bad in ("../../etc/passwd", "ABC", "g" * 64, ""):
        with pytest.raises(InvalidBlobHashError):
            store.path_for(bad)
    assert validate_hash("a" * 64) == "a" * 64


def test_extended_paths(tmp_path: Path) -> None:
    """The long-path prefix is added only on Windows and not twice."""
    assert to_extended_path(tmp_path, windows=False) == tmp_path
    extended = to_extended_path(tmp_path, windows=True)
    assert str(extended).startswith("\\\\?\\") or not str(tmp_path).startswith(("C:", "c:"))
    assert to_extended_path(Path("\\\\?\\C:\\x"), windows=True) == Path("\\\\?\\C:\\x")
    assert str(to_extended_path(Path("\\\\server\\share\\x"), windows=True)).startswith("\\\\?\\UNC\\")
