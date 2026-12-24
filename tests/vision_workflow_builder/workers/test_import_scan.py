"""Tests for vision_workflow_builder.workers.import_scan."""

import hashlib
from pathlib import Path

import pytest
from PIL import Image
from tests.vision_workflow_builder.media.conftest import write_image

from vision_workflow_builder.media.similarity import dhash, hamming_distance
from vision_workflow_builder.workers.import_scan import (
    MAX_SOURCE_NAME,
    ImportBatch,
    hash_image,
    item_entry,
    list_folder,
    natural_key,
    sha256_file,
)


def test_natural_order() -> None:
    """Digit runs sort as numbers and letters ignore case."""
    names = ["img10.png", "IMG2.png", "img1.png", "a/img3.png"]
    assert sorted(names, key=natural_key) == ["a/img3.png", "img1.png", "IMG2.png", "img10.png"]


class StopAfter:
    """Stop callback that says stop on the call after the first ``allowed`` ones."""

    def __init__(self, allowed: int) -> None:
        """Set the number of calls answered with ``False``.

        Args:
            allowed: Calls before it says stop.
        """
        self.allowed = allowed
        self.calls = 0

    def __call__(self) -> bool:
        """Count the call.

        Returns:
            ``True`` once more than ``allowed`` calls were made.
        """
        self.calls += 1
        return self.calls > self.allowed


def test_list_folder_stops_when_asked(tmp_path: Path) -> None:
    """A scan that is told to stop returns the images found so far; one never told to stop sees all."""
    for name in ("a.png", "b.png", "c.png"):
        write_image(tmp_path / name)
    assert len(list_folder(tmp_path, True, ImportBatch(), StopAfter(100))) == 3
    stopper = StopAfter(2)
    assert len(list_folder(tmp_path, True, ImportBatch(), stopper)) == 2 and stopper.calls == 3


def test_list_folder_filters_and_orders(tmp_path: Path) -> None:
    """Images come in natural order; hidden files are ignored; other files are reported."""
    for name in ("b10.png", "b2.PNG", ".hidden.png"):
        write_image(tmp_path / name)
    (tmp_path / "notes.txt").write_text("x")
    (tmp_path / "clip.mp4").write_bytes(b"")
    (tmp_path / "sub").mkdir()
    write_image(tmp_path / "sub" / "c.png")
    (tmp_path / ".git").mkdir()
    write_image(tmp_path / ".git" / "d.png")
    flat, deep = ImportBatch(), ImportBatch()
    assert [p.name for p in list_folder(tmp_path, False, flat)] == ["b2.PNG", "b10.png"]
    assert [p.name for p in list_folder(tmp_path, True, deep)] == ["b2.PNG", "b10.png", "c.png"]
    assert sorted(Path(entry["path"]).name for entry in deep.skipped) == ["clip.mp4", "notes.txt"]
    assert {entry["reason"] for entry in deep.skipped} == {"unsupported"}


def test_hash_image_applies_exif_orientation(tmp_path: Path) -> None:
    """A photo stored sideways with orientation 6 hashes like the upright picture."""
    upright = Image.open(write_image(tmp_path / "up.png", block_x=10))
    sideways = upright.transpose(Image.Transpose.ROTATE_90)
    exif = Image.Exif()
    exif[0x0112] = 6  # orientation 6 = rotate 90 degrees clockwise to display
    sideways.save(tmp_path / "side.jpg", exif=exif, quality=100)
    assert hamming_distance(hash_image(tmp_path / "side.jpg"), dhash(upright)) <= 4
    assert hamming_distance(dhash(sideways), dhash(upright)) > 4


def test_hash_image_reports_corrupt_files(tmp_path: Path) -> None:
    """A file Pillow cannot decode raises ``OSError``."""
    (tmp_path / "bad.jpg").write_bytes(b"not an image")
    (tmp_path / "empty.png").write_bytes(b"")
    for name in ("bad.jpg", "empty.png"):
        with pytest.raises(OSError, match=r"cannot identify|image file"):
            hash_image(tmp_path / name)


def test_sha256_file_and_entry(tmp_path: Path) -> None:
    """The digest matches hashlib and long names keep their end."""
    path = tmp_path / "a.bin"
    path.write_bytes(b"abc" * 1000)
    digest, size = sha256_file(path)
    assert (digest, size) == (hashlib.sha256(b"abc" * 1000).hexdigest(), 3000)
    entry = item_entry(path, digest, size, "x" * 600 + "end.png", staged=False, source_path=str(path))
    assert len(entry["source_name"]) == MAX_SOURCE_NAME and entry["source_name"].endswith("end.png")
    assert entry["frame_index"] is None and entry["staged"] is False
