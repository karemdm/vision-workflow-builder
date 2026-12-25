"""Read what import needs from an ONNX file without onnx or onnxruntime: inputs, outputs, metadata.

The server never imports ML libraries (docs/design/07-block-execution.md), so the model registry reads
the ONNX ``ModelProto`` with a minimal protobuf wire-format reader. Only the fields below are decoded;
every other field is skipped. Field numbers come from ``onnx.proto`` (onnx/onnx, Apache-2.0):

* ``ModelProto``: ir_version 1, graph 7, opset_import 8, metadata_props 14.
* ``OperatorSetIdProto``: domain 1, version 2. ``StringStringEntryProto``: key 1, value 2.
* ``GraphProto``: initializer 5, input 11, output 12.
* ``TensorProto``: name 8, external_data 13, data_location 14 (``EXTERNAL`` = 1).
* ``ValueInfoProto``: name 1, type 2. ``TypeProto``: tensor_type 1. ``TypeProto.Tensor``: elem_type
  1, shape 2. ``TensorShapeProto``: dim 1. ``Dimension``: dim_value 1, dim_param 2.

Graph inputs that are also initializers (older exporters list weights as inputs) are left out.
No code was copied from karemdm/activelabel or karemdm/continuous-learning (both read metadata through
onnx or onnxruntime, which the server may not import).
"""

from collections.abc import Iterator
from dataclasses import dataclass

VARINT = 0
FIXED64 = 1
LENGTH_DELIMITED = 2
FIXED32 = 5
MAX_VARINT_SHIFT = 63
INT64_RANGE = 1 << 64
INT64_SIGN = 1 << 63
EXTERNAL_LOCATION = 1
DEFAULT_DOMAINS = ("", "ai.onnx")

Value = int | memoryview
Dimension = int | str | None
"""A dimension: a fixed size, a symbolic name, or ``None`` when neither is given."""


class OnnxFormatError(ValueError):
    """The bytes are not a readable ONNX model."""


@dataclass(frozen=True)
class TensorInfo:
    """A graph input or output.

    Attributes:
        name: Tensor name.
        elem_type: ONNX element type (1 is float32, 10 is float16); 0 when not given.
        dims: Dimensions, or ``None`` when the rank is not given.
    """

    name: str
    elem_type: int
    dims: tuple[Dimension, ...] | None


@dataclass(frozen=True)
class OnnxHeader:
    """What the registry reads from an ONNX file.

    Attributes:
        ir_version: ONNX IR version.
        opset: Version of the default operator set, or ``None`` when not declared.
        inputs: Graph inputs that are not initializers.
        outputs: Graph outputs.
        metadata: ``metadata_props`` as a dictionary.
        external_data: Whether some weights live in files outside the model.
    """

    ir_version: int
    opset: int | None
    inputs: tuple[TensorInfo, ...]
    outputs: tuple[TensorInfo, ...]
    metadata: dict[str, str]
    external_data: bool


def read_varint(data: memoryview, position: int) -> tuple[int, int]:
    """Decode one base-128 varint.

    Args:
        data: Encoded bytes.
        position: Offset of the varint.

    Returns:
        The unsigned value and the offset after it.

    Raises:
        OnnxFormatError: If the varint is truncated or longer than ten bytes.
    """
    result = shift = 0
    while True:
        if position >= len(data):
            raise OnnxFormatError("truncated varint")
        byte = data[position]
        position += 1
        result |= (byte & 0x7F) << shift
        if not byte & 0x80:
            return result, position
        shift += 7
        if shift > MAX_VARINT_SHIFT:
            raise OnnxFormatError("varint longer than ten bytes")


def take(data: memoryview, position: int, size: int) -> tuple[memoryview, int]:
    """Slice a fixed number of bytes.

    Args:
        data: Encoded bytes.
        position: Start offset.
        size: Number of bytes.

    Returns:
        The slice and the offset after it.

    Raises:
        OnnxFormatError: If fewer bytes are left.
    """
    end = position + size
    if end > len(data):
        raise OnnxFormatError("truncated field")
    return data[position:end], end


def iter_fields(data: memoryview) -> Iterator[tuple[int, Value]]:
    """Iterate over the fields of one encoded message.

    Args:
        data: The message bytes.

    Yields:
        ``(field number, value)``: an ``int`` for varints, a view of the bytes otherwise.

    Raises:
        OnnxFormatError: For a malformed key, a group or an unknown wire type.
    """
    position = 0
    while position < len(data):
        key, position = read_varint(data, position)
        number, wire = key >> 3, key & 7
        if number == 0:
            raise OnnxFormatError("field number 0")
        value: Value
        if wire == VARINT:
            value, position = read_varint(data, position)
        elif wire == FIXED64:
            value, position = take(data, position, 8)
        elif wire == FIXED32:
            value, position = take(data, position, 4)
        elif wire == LENGTH_DELIMITED:
            size, position = read_varint(data, position)
            value, position = take(data, position, size)
        else:
            raise OnnxFormatError(f"unsupported wire type {wire}")
        yield number, value


def collect(data: memoryview) -> dict[int, list[Value]]:
    """Group the fields of a message by number.

    Args:
        data: The message bytes.

    Returns:
        Values per field number, in order.
    """
    fields: dict[int, list[Value]] = {}
    for number, value in iter_fields(data):
        fields.setdefault(number, []).append(value)
    return fields


def as_message(value: Value) -> memoryview:
    """Check that a field holds bytes (a sub-message or a string).

    Args:
        value: Field value.

    Returns:
        The bytes.

    Raises:
        OnnxFormatError: If the field is a varint.
    """
    if isinstance(value, int):
        raise OnnxFormatError("expected a length-delimited field")
    return value


def as_int(value: Value) -> int:
    """Check that a field is a varint and read it as a signed 64-bit integer.

    Args:
        value: Field value.

    Returns:
        The integer.

    Raises:
        OnnxFormatError: If the field is not a varint.
    """
    if not isinstance(value, int):
        raise OnnxFormatError("expected a varint field")
    return value - INT64_RANGE if value >= INT64_SIGN else value


def text_of(value: Value) -> str:
    """Decode a string field.

    Args:
        value: Field value.

    Returns:
        The UTF-8 text.

    Raises:
        OnnxFormatError: If the field is not valid UTF-8 bytes.
    """
    try:
        return bytes(as_message(value)).decode("utf-8")
    except UnicodeDecodeError as error:
        raise OnnxFormatError("a string field is not UTF-8") from error


def first(fields: dict[int, list[Value]], number: int) -> Value | None:
    """Return the last value of a field (protobuf keeps the last one of a repeated scalar).

    Args:
        fields: Collected fields.
        number: Field number.

    Returns:
        The value, or ``None`` when the field is absent.
    """
    values = fields.get(number)
    return values[-1] if values else None


def read_dimension(data: memoryview) -> Dimension:
    """Decode a ``TensorShapeProto.Dimension``.

    Args:
        data: The message bytes.

    Returns:
        The fixed size, the symbolic name, or ``None``.
    """
    fields = collect(data)
    value, name = first(fields, 1), first(fields, 2)
    if value is not None:
        return as_int(value)
    return text_of(name) if name is not None else None


def read_tensor_info(data: memoryview) -> TensorInfo:
    """Decode a ``ValueInfoProto`` of a tensor.

    Args:
        data: The message bytes.

    Returns:
        Name, element type and dimensions.
    """
    fields = collect(data)
    name = first(fields, 1)
    type_proto = first(fields, 2)
    elem_type, dims = 0, None
    if type_proto is not None:
        tensor = first(collect(as_message(type_proto)), 1)
        if tensor is not None:
            tensor_fields = collect(as_message(tensor))
            elem = first(tensor_fields, 1)
            elem_type = as_int(elem) if elem is not None else 0
            shape = first(tensor_fields, 2)
            if shape is not None:
                dims = tuple(read_dimension(as_message(dim)) for dim in collect(as_message(shape)).get(1, []))
    return TensorInfo(text_of(name) if name is not None else "", elem_type, dims)


def initializer_facts(values: list[Value]) -> tuple[frozenset[str], bool]:
    """Read the names of the initializers and whether any is stored outside the file.

    Args:
        values: Encoded ``TensorProto`` initializers.

    Returns:
        The names and the external-data flag.
    """
    names: set[str] = set()
    external = False
    for value in values:
        fields = collect(as_message(value))
        name = first(fields, 8)
        if name is not None:
            names.add(text_of(name))
        location = first(fields, 14)
        external = (
            external or 13 in fields or (location is not None and as_int(location) == EXTERNAL_LOCATION)
        )
    return frozenset(names), external


def default_opset(values: list[Value]) -> int | None:
    """Find the version of the default operator set.

    Args:
        values: Encoded ``OperatorSetIdProto`` entries.

    Returns:
        The version for the ``""`` or ``ai.onnx`` domain, or ``None``.
    """
    for value in values:
        fields = collect(as_message(value))
        domain, version = first(fields, 1), first(fields, 2)
        if (text_of(domain) if domain is not None else "") in DEFAULT_DOMAINS and version is not None:
            return as_int(version)
    return None


def read_metadata(values: list[Value]) -> dict[str, str]:
    """Decode ``metadata_props``.

    Args:
        values: Encoded ``StringStringEntryProto`` entries.

    Returns:
        Values by key (the last one wins).
    """
    metadata: dict[str, str] = {}
    for value in values:
        fields = collect(as_message(value))
        key, text = first(fields, 1), first(fields, 2)
        metadata[text_of(key) if key is not None else ""] = text_of(text) if text is not None else ""
    return metadata


def read_onnx_header(data: bytes | memoryview) -> OnnxHeader:
    """Decode what the registry needs from an ONNX model.

    Args:
        data: The whole ``.onnx`` file.

    Returns:
        The header.

    Raises:
        OnnxFormatError: If the bytes are not a protobuf ``ModelProto`` with a graph.
    """
    model = collect(memoryview(data))
    ir_version, graph = first(model, 1), first(model, 7)
    if ir_version is None or as_int(ir_version) <= 0 or graph is None:
        raise OnnxFormatError("not an ONNX model: no IR version or no graph")
    graph_fields = collect(as_message(graph))
    initializers, external = initializer_facts(graph_fields.get(5, []))
    inputs = tuple(
        info
        for info in (read_tensor_info(as_message(value)) for value in graph_fields.get(11, []))
        if info.name not in initializers
    )
    outputs = tuple(read_tensor_info(as_message(value)) for value in graph_fields.get(12, []))
    return OnnxHeader(
        ir_version=as_int(ir_version),
        opset=default_opset(model.get(8, [])),
        inputs=inputs,
        outputs=outputs,
        metadata=read_metadata(model.get(14, [])),
        external_data=external,
    )
