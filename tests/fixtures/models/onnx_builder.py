"""Build tiny synthetic ONNX detection, classification and segmentation models in tests, without onnx.

The file is a protobuf ``ModelProto`` written by hand (field numbers from onnx.proto, onnx/onnx,
Apache-2.0). The graph ignores the pixels: ``output0 = ReduceMean(images) * 0 + predictions``, so the
model always returns the fixed head ``predictions``: a raw YOLO head ``[1, 4 + classes, anchors]`` (boxes as
centre, width and height in input pixels, then one score per class), or an end-to-end head ``[1, N, 6]``
(rows ``x1, y1, x2, y2, score, class``, NMS already applied), classifier scores ``[1, classes]`` or
per-pixel segmenter scores ``[1, classes, height, width]``. ``zero_shot_model`` gives an OWL-style
open-vocabulary detector the same way: two fixed outputs, ``logits = mean * 0 + logit values`` and
``pred_boxes = mean * 0 + box values``. Opset 13 keeps ``axes`` of ReduceMean an attribute.
"""

import struct
from collections.abc import Sequence
from typing import Any

FLOAT = 1
ATTRIBUTE_INT = 2
ATTRIBUTE_INTS = 7
VARINT = 0
LENGTH_DELIMITED = 2
OPSET = 13
IR_VERSION = 7
INT64_RANGE = 1 << 64
END_TO_END_VALUES = 6

Dim = int | str | None


def varint(value: int) -> bytes:
    """Encode a base-128 varint (negative numbers as 64-bit two's complement).

    Args:
        value: The integer.

    Returns:
        The encoded bytes.
    """
    value %= INT64_RANGE
    out = bytearray()
    while True:
        byte = value & 0x7F
        value >>= 7
        if value:
            out.append(byte | 0x80)
        else:
            out.append(byte)
            return bytes(out)


def int_field(number: int, value: int) -> bytes:
    """Encode a varint field.

    Args:
        number: Field number.
        value: The integer.

    Returns:
        Key and value.
    """
    return varint(number << 3 | VARINT) + varint(value)


def bytes_field(number: int, value: bytes | str) -> bytes:
    """Encode a length-delimited field.

    Args:
        number: Field number.
        value: Bytes, or text encoded as UTF-8.

    Returns:
        Key, length and value.
    """
    data = value.encode("utf-8") if isinstance(value, str) else value
    return varint(number << 3 | LENGTH_DELIMITED) + varint(len(data)) + data


def dimension(dim: Dim) -> bytes:
    """Encode a ``TensorShapeProto.Dimension``.

    Args:
        dim: Fixed size, symbolic name or ``None``.

    Returns:
        The message.
    """
    if isinstance(dim, int):
        return int_field(1, dim)
    return bytes_field(2, dim) if dim is not None else b""


def value_info(name: str, dims: Sequence[Dim] | None, elem_type: int = FLOAT) -> bytes:
    """Encode a ``ValueInfoProto`` of a tensor.

    Args:
        name: Tensor name.
        dims: Dimensions, or ``None`` for an unknown rank.
        elem_type: ONNX element type.

    Returns:
        The message.
    """
    tensor = int_field(1, elem_type)
    if dims is not None:
        tensor += bytes_field(2, b"".join(bytes_field(1, dimension(dim)) for dim in dims))
    return bytes_field(1, name) + bytes_field(2, bytes_field(1, tensor))


def float_tensor(name: str, dims: Sequence[int], values: Sequence[float], external: bool = False) -> bytes:
    """Encode a float ``TensorProto`` initializer.

    Args:
        name: Tensor name.
        dims: Shape.
        values: Values in row-major order.
        external: Mark the data as stored in an external file instead.

    Returns:
        The message.
    """
    message = b"".join(int_field(1, dim) for dim in dims) + int_field(2, FLOAT) + bytes_field(8, name)
    if external:
        return message + bytes_field(13, bytes_field(1, "location") + bytes_field(2, "weights.bin"))
    return message + bytes_field(9, struct.pack(f"<{len(values)}f", *values))


def node(op_type: str, inputs: Sequence[str], output: str, attributes: bytes = b"") -> bytes:
    """Encode a ``NodeProto``.

    Args:
        op_type: Operator.
        inputs: Input tensor names.
        output: Output tensor name.
        attributes: Encoded attribute fields.

    Returns:
        The message.
    """
    names = b"".join(bytes_field(1, name) for name in inputs)
    return (
        names
        + bytes_field(2, output)
        + bytes_field(3, f"{op_type}_{output}")
        + bytes_field(4, op_type)
        + attributes
    )


def reduce_mean_attributes() -> bytes:
    """Encode ``axes=[1, 2, 3]`` and ``keepdims=0`` of ReduceMean.

    Returns:
        The two attribute fields.
    """
    axes = (
        bytes_field(1, "axes")
        + b"".join(int_field(8, axis) for axis in (1, 2, 3))
        + int_field(20, ATTRIBUTE_INTS)
    )
    keepdims = bytes_field(1, "keepdims") + int_field(3, 0) + int_field(20, ATTRIBUTE_INT)
    return bytes_field(5, axes) + bytes_field(5, keepdims)


def head(boxes: Sequence[Sequence[float]], class_count: int) -> list[float]:
    """Lay out anchors as a raw YOLO head ``[4 + classes, anchors]`` in row-major order.

    Args:
        boxes: One ``(cx, cy, w, h, class index, score)`` per anchor.
        class_count: Number of classes.

    Returns:
        The flattened head; scores of other classes are 0.
    """
    rows = [[0.0] * len(boxes) for _ in range(4 + class_count)]
    for anchor, (cx, cy, w, h, label, score) in enumerate(boxes):
        for row, value in enumerate((cx, cy, w, h)):
            rows[row][anchor] = value
        rows[4 + int(label)][anchor] = score
    return [value for row in rows for value in row]


def predictions_model(
    shape: Sequence[int],
    values: Sequence[float],
    *,
    input_dims: Sequence[Dim] | None = (1, 3, 64, 64),
    output_dims: Sequence[Dim] | None = None,
    metadata: dict[str, str] | None = None,
    op_type: str = "Add",
    external: bool = False,
) -> bytes:
    """Build a model whose output is a fixed tensor, whatever the image.

    Args:
        shape: Shape of the output tensor.
        values: Its values in row-major order.
        input_dims: Declared input shape, or ``None`` for an unknown rank.
        output_dims: Declared output shape; ``shape`` by default.
        metadata: ``metadata_props`` entries.
        op_type: Operator of the last node (an unknown one makes a model ONNX Runtime refuses).
        external: Declare the predictions as stored in an external file.

    Returns:
        The ``.onnx`` bytes.
    """
    graph = (
        bytes_field(1, node("ReduceMean", ["images"], "mean", reduce_mean_attributes()))
        + bytes_field(1, node("Mul", ["mean", "zero"], "nothing"))
        + bytes_field(1, node(op_type, ["nothing", "predictions"], "output0"))
        + bytes_field(2, "synthetic")
        + bytes_field(5, float_tensor("zero", [1], [0.0]))
        + bytes_field(5, float_tensor("predictions", shape, values, external))
        + bytes_field(11, value_info("images", input_dims))
        + bytes_field(12, value_info("output0", shape if output_dims is None else output_dims))
    )
    return model_bytes(graph, metadata)


def detector_model(boxes: Sequence[Sequence[float]], class_count: int, **options: Any) -> bytes:
    """Build a raw-head detector that always returns the given anchors.

    Args:
        boxes: One ``(cx, cy, w, h, class index, score)`` per anchor, in input pixels.
        class_count: Number of classes.
        **options: Options of ``predictions_model`` (``input_dims``, ``output_dims``, ``metadata``,
            ``op_type``, ``external``); the output shape is ``[1, 4 + classes, anchors]``.

    Returns:
        The ``.onnx`` bytes.
    """
    return predictions_model([1, 4 + class_count, len(boxes)], head(boxes, class_count), **options)


def end_to_end_model(rows: Sequence[Sequence[float]], **options: Any) -> bytes:
    """Build an end-to-end detector (NMS inside the graph) that always returns the given rows.

    Args:
        rows: One ``(x1, y1, x2, y2, score, class index)`` per row, in input pixels.
        **options: Options of ``predictions_model``; the output shape is ``[1, N, 6]``.

    Returns:
        The ``.onnx`` bytes.
    """
    return predictions_model(
        [1, len(rows), END_TO_END_VALUES], [float(v) for row in rows for v in row], **options
    )


def classifier_model(scores: Sequence[float], **options: Any) -> bytes:
    """Build a classifier that always returns the given class scores.

    Args:
        scores: One score (logit or probability) per class.
        **options: Options of ``predictions_model``; the output shape is ``[1, classes]``.

    Returns:
        The ``.onnx`` bytes.
    """
    return predictions_model([1, len(scores)], [float(score) for score in scores], **options)


def segmenter_model(maps: Sequence[Sequence[Sequence[float]]], **options: Any) -> bytes:
    """Build a semantic segmenter that always returns the given per-pixel class scores.

    Args:
        maps: One ``height x width`` grid of scores (logits or probabilities) per class.
        **options: Options of ``predictions_model``; the output shape is ``[1, classes, height, width]``.

    Returns:
        The ``.onnx`` bytes.
    """
    shape = [1, len(maps), len(maps[0]), len(maps[0][0])]
    return predictions_model(shape, [float(v) for grid in maps for row in grid for v in row], **options)


def model_bytes(graph: bytes, metadata: dict[str, str] | None) -> bytes:
    """Wrap a graph into a ``ModelProto``.

    Args:
        graph: The encoded ``GraphProto``.
        metadata: ``metadata_props`` entries.

    Returns:
        The ``.onnx`` bytes.
    """
    model = (
        int_field(1, IR_VERSION)
        + bytes_field(2, "vwb-tests")
        + bytes_field(7, graph)
        + bytes_field(8, bytes_field(1, "") + int_field(2, OPSET))
    )
    for key, value in (metadata or {}).items():
        model += bytes_field(14, bytes_field(1, key) + bytes_field(2, value))
    return model


def zero_shot_model(
    logits: Sequence[Sequence[float]],
    boxes: Sequence[Sequence[float]],
    *,
    vocabulary: Sequence[str] | None = None,
    side: int = 64,
    output_dims: dict[str, Sequence[Dim] | None] | None = None,
    output_names: Sequence[str] = ("logits", "pred_boxes"),
    task: str | None = "zero_shot_detect",
    input_dims: Sequence[Dim] | None = None,
) -> bytes:
    """Build an OWL-style zero-shot detector that always returns the given logits and boxes.

    Args:
        logits: One row of vocabulary logits per box.
        boxes: One ``(cx, cy, w, h)`` per box, relative to the square input.
        vocabulary: The ``names`` metadata (a Python list literal); left out when ``None``.
        side: Side of the square image input.
        output_dims: Declared shape per output name; the real shape by default.
        output_names: Names of the logits and boxes outputs.
        task: The ``task`` metadata; left out when ``None``.
        input_dims: Declared input shape; ``[1, 3, side, side]`` by default.

    Returns:
        The ``.onnx`` bytes.
    """
    shapes = {"logits": [1, len(logits), len(logits[0]) if logits else 0], "boxes": [1, len(boxes), 4]}
    declared = output_dims or {}
    logits_name, boxes_name = output_names
    graph = (
        bytes_field(1, node("ReduceMean", ["images"], "mean", reduce_mean_attributes()))
        + bytes_field(1, node("Mul", ["mean", "zero"], "nothing"))
        + bytes_field(1, node("Add", ["nothing", "logit_values"], logits_name))
        + bytes_field(1, node("Add", ["nothing", "box_values"], boxes_name))
        + bytes_field(2, "synthetic")
        + bytes_field(5, float_tensor("zero", [1], [0.0]))
        + bytes_field(5, float_tensor("logit_values", shapes["logits"], [v for row in logits for v in row]))
        + bytes_field(5, float_tensor("box_values", shapes["boxes"], [v for row in boxes for v in row]))
        + bytes_field(11, value_info("images", input_dims or (1, 3, side, side)))
        + bytes_field(12, value_info(logits_name, declared.get(logits_name, shapes["logits"])))
        + bytes_field(12, value_info(boxes_name, declared.get(boxes_name, shapes["boxes"])))
    )
    metadata = {"task": task} if task is not None else {}
    if vocabulary is not None:
        metadata["names"] = repr(list(vocabulary))
    return model_bytes(graph, metadata)
