"""Write the fixtures of the frontend end-to-end smoke: a tiny image folder and a tiny detector.

The detector reuses the hand-written ONNX builder of the Python tests (``tests/fixtures/models``), so the
smoke needs no ``onnx`` package. Its graph ignores the pixels and always returns the same boxes, so every
image gets the same regions. Run from the repository root: ``python -m tools.e2e_fixtures``.
"""

import argparse
import sys
from collections.abc import Sequence
from pathlib import Path

from PIL import Image
from tests.fixtures.models.onnx_builder import detector_model

DEFAULT_OUTPUT = Path("frontend") / "tests" / "fixtures" / "e2e"
CLASS_NAME = "square"
SIDE = 64
IMAGE_COLOURS = ((200, 60, 60), (60, 160, 90), (70, 90, 200))
# One (cx, cy, w, h, class index, score) per anchor, in input pixels.
ANCHORS = ((32.0, 32.0, 24.0, 24.0, 0, 0.9), (16.0, 16.0, 10.0, 10.0, 0, 0.8))


def write_images(folder: Path) -> list[Path]:
    """Write one plain PNG per colour of ``IMAGE_COLOURS``.

    Args:
        folder: Output folder, created when missing.

    Returns:
        The written files, in name order.
    """
    folder.mkdir(parents=True, exist_ok=True)
    paths = []
    for index, colour in enumerate(IMAGE_COLOURS, start=1):
        path = folder / f"image-{index}.png"
        Image.new("RGB", (SIDE, SIDE), colour).save(path, format="PNG", optimize=True)
        paths.append(path)
    return paths


def write_model(path: Path) -> Path:
    """Write the fixed-output detector with one class, ``CLASS_NAME``.

    Args:
        path: Output ``.onnx`` file; its folder is created when missing.

    Returns:
        The written path.
    """
    path.parent.mkdir(parents=True, exist_ok=True)
    metadata = {"names": repr({0: CLASS_NAME}), "task": "detect"}
    path.write_bytes(detector_model(ANCHORS, 1, input_dims=(1, 3, SIDE, SIDE), metadata=metadata))
    return path


def main(argv: Sequence[str] | None = None) -> int:
    """Write the image folder and the model.

    Args:
        argv: Command-line arguments; ``sys.argv`` when ``None``.

    Returns:
        The process exit code.
    """
    parser = argparse.ArgumentParser(description="Write the fixtures of the frontend e2e smoke.")
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT, help="Output folder")
    arguments = parser.parse_args(argv)
    images = write_images(arguments.output / "images")
    model = write_model(arguments.output / "detector.onnx")
    for path in (*images, model):
        sys.stdout.write(f"{path}\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
