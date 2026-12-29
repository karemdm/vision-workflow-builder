"""Tests for vision_workflow_builder.storage.blobs."""

import hashlib
import io
import os
from pathlib import Path

import pytest

from vision_workflow_builder.storage import blobs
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


def test_batch_put_skips_the_flush_and_repairs_a_damaged_blob(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """``durable=False`` never flushes; a blob of the wrong size is written again, a whole one is not."""
    flushed: list[int] = []
    real_fsync = os.fsync
    monkeypatch.setattr(
        blobs.os, "fsync", lambda descriptor: flushed.append(descriptor) or real_fsync(descriptor)
    )
    store = BlobStore(tmp_path)
    digest = store.put(b"content", durable=False)
    assert flushed == [] and store.exists(digest, 7) and not store.exists(digest, 3)
    store.path_for(digest).write_bytes(b"")  # what a power loss can leave behind
    assert not store.exists(digest, 7)
    assert store.put(b"content") == digest and len(flushed) == 1
    assert store.verify(digest)
    before = store.path_for(digest).stat().st_mtime_ns
    store.put(b"content", durable=False)
    assert store.path_for(digest).stat().st_mtime_ns == before


def test_concurrent_put_of_the_same_content_tolerates_a_held_blob(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A rename refused because the same blob already landed is not an error; any other refusal is."""
    store = BlobStore(tmp_path)
    digest = hashlib.sha256(b"same").hexdigest()

    def lands_first(source: str, target: str) -> None:
        Path(target).parent.mkdir(parents=True, exist_ok=True)
        Path(target).write_bytes(b"same")
        raise PermissionError("held open")

    monkeypatch.setattr(blobs.os, "replace", lands_first)
    assert store.put(b"same", durable=False) == digest

    def refused(source: str, target: str) -> None:
        raise PermissionError("denied")

    monkeypatch.setattr(blobs.os, "replace", refused)
    with pytest.raises(PermissionError):
        store.put(b"other", durable=False)
    assert list((tmp_path / "_tmp").iterdir()) == []


@pytest.mark.parametrize("posix", [True, False])
def test_sync_flushes_each_fan_out_folder_once_on_posix(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, posix: bool
) -> None:
    """Each fan-out folder of a batch is flushed once on POSIX; Windows skips it."""
    opened: list[Path] = []
    flushed: list[int] = []
    closed: list[int] = []
    monkeypatch.setattr(blobs, "SYNC_FOLDERS", posix)
    monkeypatch.setattr(blobs.os, "open", lambda path, flags: opened.append(Path(path)) or len(opened))
    monkeypatch.setattr(blobs.os, "fsync", flushed.append)
    monkeypatch.setattr(blobs.os, "close", closed.append)
    store = BlobStore(tmp_path)
    first, second = "ab" + "0" * 62, "ab" + "1" * 62
    store.sync([first, second, first])
    if not posix:
        assert opened == []
        return
    assert opened == sorted([tmp_path / "ab", tmp_path / "ab" / "00", tmp_path / "ab" / "11"])
    assert flushed == closed == [1, 2, 3]
