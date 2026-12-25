"""Tests for vision_workflow_builder.models.onnx_header."""

import pytest
from tests.fixtures.models.onnx_builder import bytes_field, detector_model, int_field, varint

from vision_workflow_builder.models.onnx_header import (
    OnnxFormatError,
    TensorInfo,
    as_int,
    as_message,
    read_onnx_header,
    read_varint,
)

ANCHORS = [(32, 32, 32, 16, 1, 0.9)]


def test_reads_inputs_outputs_metadata_and_opset() -> None:
    """The synthetic detector's header is decoded; initializers are not listed as inputs."""
    header = read_onnx_header(
        detector_model(ANCHORS, 2, input_dims=(1, 3, "height", None), metadata={"names": "{0: 'a', 1: 'b'}"})
    )
    assert header.ir_version == 7 and header.opset == 13
    assert header.inputs == (TensorInfo("images", 1, (1, 3, "height", None)),)
    assert header.outputs == (TensorInfo("output0", 1, (1, 6, 1)),)
    assert header.metadata == {"names": "{0: 'a', 1: 'b'}"}
    assert header.external_data is False


def test_external_weights_are_flagged() -> None:
    """An initializer stored outside the file is reported."""
    assert read_onnx_header(detector_model(ANCHORS, 2, external=True)).external_data is True


def test_initializers_listed_as_inputs_are_left_out() -> None:
    """Older exporters list weights as graph inputs; only the image input is kept."""
    graph = (
        bytes_field(5, bytes_field(8, "w"))
        + bytes_field(11, bytes_field(1, "w"))
        + bytes_field(11, bytes_field(1, "x"))
    )
    model = (
        int_field(1, 3) + bytes_field(7, graph) + bytes_field(8, bytes_field(1, "custom") + int_field(2, 1))
    )
    header = read_onnx_header(model)
    assert header.inputs == (TensorInfo("x", 0, None),)
    assert header.opset is None


def test_fixed_width_fields_are_skipped() -> None:
    """Fixed 32 and 64-bit fields are read past without being decoded."""
    fixed = varint(3 << 3 | 1) + bytes(8) + varint(4 << 3 | 5) + bytes(4)
    assert read_onnx_header(int_field(1, 3) + fixed + bytes_field(7, b"")).inputs == ()


@pytest.mark.parametrize(
    ("data", "message"),
    [
        (b"not an onnx model", "wire type 6"),
        (varint(2 << 3 | 3), "wire type 3"),
        (b"", "not an ONNX model"),
        (int_field(1, 3), "not an ONNX model"),
        (bytes_field(7, b""), "not an ONNX model"),
        (int_field(1, 0) + bytes_field(7, b""), "not an ONNX model"),
        (bytes([0x08, 0x80]), "truncated varint"),
        (varint(7 << 3 | 2) + varint(10) + b"x", "truncated field"),
        (b"\x00", "field number 0"),
        (int_field(1, 3) + bytes_field(7, bytes_field(11, bytes_field(1, b"\xff"))), "not UTF-8"),
        (int_field(1, 3) + bytes_field(7, int_field(11, 1)), "length-delimited"),
    ],
)
def test_bad_bytes_are_refused(data: bytes, message: str) -> None:
    """Truncated, malformed or graph-less data is not an ONNX model."""
    with pytest.raises(OnnxFormatError, match=message):
        read_onnx_header(data)


def test_varint_helpers() -> None:
    """Varints longer than ten bytes are refused; negative int64 values come back signed."""
    with pytest.raises(OnnxFormatError, match="longer than ten bytes"):
        read_varint(memoryview(b"\xff" * 11), 0)
    value, _ = read_varint(memoryview(varint(-1)), 0)
    assert as_int(value) == -1
    with pytest.raises(OnnxFormatError, match="varint field"):
        as_int(memoryview(b""))
    with pytest.raises(OnnxFormatError, match="length-delimited"):
        as_message(1)
