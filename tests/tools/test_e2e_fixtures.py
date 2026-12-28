"""Tests for the writer of the frontend e2e fixtures."""

from pathlib import Path

import pytest
from PIL import Image

from tools import e2e_fixtures
from vision_workflow_builder.models.inspection import inspect_model
from vision_workflow_builder.models.onnx_header import read_onnx_header

COMMITTED = Path(__file__).resolve().parents[2] / e2e_fixtures.DEFAULT_OUTPUT


def test_main_writes_small_images_and_a_one_class_detector(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    """The images are plain squares and the model is a detector of the one fixture class."""
    assert e2e_fixtures.main(["--output", str(tmp_path)]) == 0
    images = sorted((tmp_path / "images").iterdir())
    assert [path.name for path in images] == ["image-1.png", "image-2.png", "image-3.png"]
    for path, colour in zip(images, e2e_fixtures.IMAGE_COLOURS, strict=True):
        with Image.open(path) as image:
            assert image.size == (e2e_fixtures.SIDE, e2e_fixtures.SIDE)
            assert image.getpixel((0, 0)) == colour
    model = tmp_path / "detector.onnx"
    facts = inspect_model(read_onnx_header(model.read_bytes()), None)
    assert (facts.task, facts.class_names) == ("detection", (e2e_fixtures.CLASS_NAME,))
    assert all(path.stat().st_size < 4096 for path in (*images, model))
    assert capsys.readouterr().out.splitlines() == [str(path) for path in (*images, model)]


def test_committed_fixtures_match_the_writer(tmp_path: Path) -> None:
    """The committed files are exactly what the writer gives, so they can be rebuilt."""
    written = [*e2e_fixtures.write_images(tmp_path / "images"), e2e_fixtures.write_model(tmp_path / "m.onnx")]
    committed = [*sorted((COMMITTED / "images").iterdir()), COMMITTED / "detector.onnx"]
    assert [path.read_bytes() for path in written] == [path.read_bytes() for path in committed]
