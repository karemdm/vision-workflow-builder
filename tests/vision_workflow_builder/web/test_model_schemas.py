"""Tests for vision_workflow_builder.web.model_schemas."""

import pytest
from pydantic import ValidationError

from vision_workflow_builder.models.inspection import MAX_CLASSES
from vision_workflow_builder.models.service import ModelImportSpec
from vision_workflow_builder.web.model_schemas import CLASS_NAME_CAP, ModelImportRequest


def test_request_becomes_the_domain_spec() -> None:
    """Every field reaches the spec; class names become a tuple and stay ``None`` when omitted."""
    spec = ModelImportRequest(path="/m.onnx", name="Yolo", class_names=["a", "b"]).to_spec()
    assert spec == ModelImportSpec(path="/m.onnx", name="Yolo", class_names=("a", "b"))
    assert ModelImportRequest(path="/m.onnx").to_spec() == ModelImportSpec(path="/m.onnx")


@pytest.mark.parametrize(
    "changes",
    [
        {"path": ""},
        {"extra": 1},
        {"class_names": ["a"] * (MAX_CLASSES + 1)},
        {"class_names": ["a" * (CLASS_NAME_CAP + 1)]},
    ],
)
def test_request_refuses_absurd_bodies(changes: dict[str, object]) -> None:
    """Empty paths, unknown fields and oversized class lists fail validation early."""
    with pytest.raises(ValidationError):
        ModelImportRequest.model_validate({"path": "/m.onnx", **changes})
