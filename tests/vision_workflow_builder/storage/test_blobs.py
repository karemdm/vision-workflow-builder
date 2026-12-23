import hashlib
import io
from pathlib import Path

import pytest

from vision_workflow_builder.storage.blobs import (
    CHUNK_SIZE,
    BlobStore,
    InvalidBlobHashError,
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
