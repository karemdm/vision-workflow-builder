"""Check that an ONNX header describes a model a model block can run, and read its facts.

Supported: one image input ``[batch, 3, height, width]`` (float32 or float16) and either a YOLO-style
raw output ``[batch, 4 + classes, anchors]`` (or its transpose), boxes as centre, width and height in
input pixels followed by one score per class (YOLOv8, YOLO11 exports; head ``raw``), or an end-to-end
output ``[batch, N, 6]`` with N fixed and at most 1000, rows ``x1, y1, x2, y2, score, class`` with NMS
inside the graph (YOLOv10-style or ``nms=True`` exports; head ``end_to_end``). A fixed ``[1, N, 6]``
shape is always read as end-to-end (a raw head has thousands of anchors). The input size comes from
the fixed input dimensions, else from the Ultralytics ``imgsz`` metadata. Class names come from the
Ultralytics ``names`` metadata (a Python dict literal such as ``{0: 'person', 1: 'car'}``, read with
``ast.literal_eval``), else from the names given at import; when both exist they must agree.
A ``task`` metadata entry other than ``detect``, ``classify``, ``segment`` or ``zero_shot_detect`` is
refused.

Classifiers (task ``classification``, head ``class_scores``): the same image input and one output
``[batch, classes]``, one score per class (logits or probabilities). A model is a classifier when its
Ultralytics ``task`` metadata is ``classify``, or, without a ``task`` entry, when its first output has
rank 2, a batch dimension of 1 (or not fixed) and either no fixed class dimension or exactly as many as
the class names. Any other rank-2 output keeps the detector rules (an ``[N, 6]`` output is then an
end-to-end head without a batch dimension and is refused).

Semantic segmenters (task ``semantic_segmentation``, head ``class_map``): the same image input and one
output ``[batch, classes, height, width]``, one score per class for every cell of a grid that covers the
whole input (logits or probabilities; the grid may be smaller than the input). A model is a semantic
segmenter when its Ultralytics ``task`` metadata is ``segment`` and its first output is not rank 3, or,
without a ``task`` entry, when its first output has rank 4. Its batch dimension must be 1 (or not fixed)
and a fixed class dimension must equal the number of class names. Ultralytics also writes ``task:
segment`` into YOLO-seg *instance* segmentation exports, whose first output is a rank-3 detection head
next to mask prototypes: those are refused as not supported yet (``model_task_unsupported``).

Zero-shot detectors (task ``zero_shot_detection``, head ``text_queries``, run by the Zero-shot detect
block): an OWL-ViT / OWLv2 style export whose ``task`` metadata is ``zero_shot_detect``, with a square
image input and two outputs named ``logits`` (``[batch, boxes, prompts]``) and ``pred_boxes``
(``[batch, boxes, 4]``). Its class names are its vocabulary, the prompts whose text embeddings the export
baked into the graph (``names`` metadata, or the names given at import).

Reading the Ultralytics metadata (``names``, ``imgsz``, ``task``) is adapted from
``ultralytics_metadata`` in karemdm/activelabel (Apache-2.0), ``training/workers/own_model.py``.
"""

import ast
from collections.abc import Sequence
from dataclasses import dataclass

from vision_workflow_builder.core.model_heads import (
    HEAD_CLASS_MAP,
    HEAD_CLASS_SCORES,
    HEAD_END_TO_END,
    HEAD_RAW,
    HEAD_TEXT_QUERIES,
    TASK_CLASSIFICATION,
    TASK_DETECTION,
    TASK_SEMANTIC_SEGMENTATION,
    TASK_ZERO_SHOT_DETECTION,
)
from vision_workflow_builder.models.errors import ModelError, ModelErrorCode
from vision_workflow_builder.models.onnx_header import Dimension, OnnxHeader

DETECT_TASK = "detect"
CLASSIFY_TASK = "classify"
SEGMENT_TASK = "segment"
ZERO_SHOT_TASK = "zero_shot_detect"
KNOWN_TASKS = (DETECT_TASK, CLASSIFY_TASK, SEGMENT_TASK, ZERO_SHOT_TASK)
LOGITS_OUTPUT = "logits"
BOXES_OUTPUT = "pred_boxes"
CLASSIFIER_OUTPUT_RANK = 2
SEGMENTER_OUTPUT_RANK = 4
BOX_VALUES = 4
IMAGE_CHANNELS = 3
INPUT_RANK = 4
OUTPUT_RANK = 3
FLOAT32, FLOAT16 = 1, 10
MAX_END_TO_END_DETECTIONS = 1000
END_TO_END_VALUES = 6
MAX_CLASSES = 10_000
MAX_CLASS_NAME_LENGTH = 200
MAX_INPUT_SIDE = 8192


@dataclass(frozen=True)
class ModelFacts:
    """What the registry stores about a model.

    Attributes:
        input_width: Width of the network input in pixels.
        input_height: Height of the network input in pixels.
        class_names: Class names in model index order.
        head: ``raw``, ``end_to_end``, ``class_scores``, ``class_map`` or ``text_queries``
            (see ``core/model_heads.py``).
        task: ``detection``, ``classification``, ``semantic_segmentation`` or ``zero_shot_detection``.
    """

    input_width: int
    input_height: int
    class_names: tuple[str, ...]
    head: str = HEAD_RAW
    task: str = TASK_DETECTION


def invalid(detail: str, **params: object) -> ModelError:
    """Build the error of a model no block can run.

    Args:
        detail: What is wrong.
        **params: Values for the translated message.

    Returns:
        A ``model_invalid`` error.
    """
    return ModelError(ModelErrorCode.MODEL_INVALID, detail, dict(params))


def literal(text: str, key: str) -> object:
    """Parse a metadata value written as a Python literal.

    Args:
        text: The value.
        key: Its metadata key, for the error.

    Returns:
        The parsed value.

    Raises:
        ModelError: ``model_invalid`` when it is not a literal.
    """
    try:
        return ast.literal_eval(text)
    except (ValueError, SyntaxError, MemoryError, RecursionError) as error:
        raise invalid(f"the metadata entry {key!r} cannot be read", key=key) from error


def clean_class_names(names: Sequence[object]) -> tuple[str, ...]:
    """Check a list of class names.

    Args:
        names: Candidate names in index order.

    Returns:
        The trimmed names.

    Raises:
        ModelError: ``validation_error`` for an empty list, too many names, or an empty or too long name.
    """
    cleaned = tuple(str(name).strip() for name in names)
    if not 1 <= len(cleaned) <= MAX_CLASSES:
        raise ModelError(
            ModelErrorCode.VALIDATION,
            f"a model needs between 1 and {MAX_CLASSES} classes",
            {"field": "class_names"},
        )
    if any(not name or len(name) > MAX_CLASS_NAME_LENGTH for name in cleaned):
        raise ModelError(
            ModelErrorCode.VALIDATION,
            f"class names must be 1 to {MAX_CLASS_NAME_LENGTH} characters",
            {"field": "class_names"},
        )
    return cleaned


def metadata_class_names(metadata: dict[str, str]) -> tuple[str, ...] | None:
    """Read the Ultralytics ``names`` entry.

    Args:
        metadata: Model metadata.

    Returns:
        Names in index order, or ``None`` when the entry is absent.

    Raises:
        ModelError: ``model_invalid`` when the entry is not a dict of consecutive indexes or a list.
    """
    if "names" not in metadata:
        return None
    found = literal(metadata["names"], "names")
    if isinstance(found, dict):
        if sorted(found) != list(range(len(found))):
            raise invalid("the metadata class indexes are not 0, 1, 2...", key="names")
        found = [found[index] for index in range(len(found))]
    if not isinstance(found, list | tuple):
        raise invalid("the metadata class names are not a list", key="names")
    return clean_class_names(found)


def choose_class_names(header: OnnxHeader, given: Sequence[str] | None) -> tuple[str, ...]:
    """Pick the class names from the metadata or the import request.

    Args:
        header: Model header.
        given: Names given at import, if any.

    Returns:
        The class names.

    Raises:
        ModelError: ``model_classes_missing`` when neither exists, ``model_classes_conflict`` when they
            differ, ``validation_error`` for unusable names.
    """
    from_metadata = metadata_class_names(header.metadata)
    from_request = clean_class_names(given) if given is not None else None
    if from_metadata is None and from_request is None:
        raise ModelError(
            ModelErrorCode.MODEL_CLASSES_MISSING,
            "the model does not name its classes; give class_names",
            {"field": "class_names"},
        )
    if from_metadata is not None and from_request is not None and from_metadata != from_request:
        raise ModelError(
            ModelErrorCode.MODEL_CLASSES_CONFLICT,
            "class_names differ from the class names stored in the model",
            {"field": "class_names", "model_classes": len(from_metadata)},
        )
    names = from_metadata if from_metadata is not None else from_request
    assert names is not None  # one of them exists, checked above
    return names


def fixed(dim: Dimension) -> int | None:
    """Return a dimension when it is a positive fixed size.

    Args:
        dim: The dimension.

    Returns:
        The size, or ``None`` for symbolic, unknown or non-positive dimensions.
    """
    return dim if isinstance(dim, int) and dim > 0 else None


def input_size(header: OnnxHeader) -> tuple[int, int]:
    """Read the network input size.

    Args:
        header: Model header.

    Returns:
        ``(width, height)``.

    Raises:
        ModelError: ``model_invalid`` for a model without exactly one image input or with an unknown size.
    """
    if len(header.inputs) != 1:
        raise invalid(f"a model has one image input, this model has {len(header.inputs)}")
    tensor = header.inputs[0]
    if tensor.elem_type not in (FLOAT32, FLOAT16) or tensor.dims is None or len(tensor.dims) != INPUT_RANK:
        raise invalid("the model input is not a float image tensor [batch, 3, height, width]")
    channels = fixed(tensor.dims[1])
    if channels is not None and channels != IMAGE_CHANNELS:
        raise invalid(f"the model input has {channels} channels, not 3")
    height, width = fixed(tensor.dims[2]), fixed(tensor.dims[3])
    if (height is None or width is None) and "imgsz" in header.metadata:
        side = literal(header.metadata["imgsz"], "imgsz")
        pair = list(side) if isinstance(side, list | tuple) else [side, side]
        sizes = [value for value in pair if isinstance(value, int) and not isinstance(value, bool)]
        if len(pair) == len(sizes) == 2:
            height, width = height or sizes[0], width or sizes[1]
    if height is None or width is None or not (0 < width <= MAX_INPUT_SIDE and 0 < height <= MAX_INPUT_SIDE):
        raise invalid(
            f"the model input size is unknown (not fixed, not in its metadata) or above {MAX_INPUT_SIDE}"
        )
    return width, height


def is_end_to_end_shape(sizes: Sequence[int | None]) -> bool:
    """Tell whether fixed output sizes ``(N, values)`` describe an end-to-end head.

    Args:
        sizes: The fixed sizes of the last two dimensions (``None`` when not fixed).

    Returns:
        ``True`` for ``N`` fixed and at most 1000 rows of 6 values.
    """
    rows, values = sizes
    return values == END_TO_END_VALUES and rows is not None and rows <= MAX_END_TO_END_DETECTIONS


def check_output(header: OnnxHeader, class_count: int) -> str:
    """Classify the first output and check that it can be a detection head for the classes.

    Args:
        header: Model header.
        class_count: Number of classes.

    Returns:
        ``end_to_end`` for ``[batch, N, 6]`` (N fixed, at most 1000), else ``raw``.

    Raises:
        ModelError: ``model_output_unsupported`` for an unbatched ``[N, 6]`` end-to-end head;
            ``model_invalid`` when there is no output, its rank is not 3, or no fixed dimension
            leaves room for ``4 + classes`` values.
    """
    if not header.outputs:
        raise invalid("the model has no output")
    dims = header.outputs[0].dims
    if dims is None:
        return HEAD_RAW
    sizes = [fixed(dim) for dim in dims[1:]]
    if len(dims) == OUTPUT_RANK - 1 and is_end_to_end_shape([fixed(dims[0]), sizes[0]]):
        raise ModelError(
            ModelErrorCode.MODEL_OUTPUT_UNSUPPORTED,
            f"the model output {list(dims)} looks like an end-to-end head without a batch dimension; "
            "export it as [1, N, 6]",
            {"shape": list(dims)},
        )
    if len(dims) != OUTPUT_RANK:
        raise invalid(f"the model output has rank {len(dims)}, a YOLO detection output has rank 3")
    if is_end_to_end_shape(sizes):
        return HEAD_END_TO_END
    if all(size is not None for size in sizes) and BOX_VALUES + class_count not in sizes:
        raise invalid(
            f"the model output {list(dims)} does not hold 4 box values and {class_count} class scores",
            classes=class_count,
        )
    return HEAD_RAW


def is_classifier(header: OnnxHeader, class_count: int) -> bool:
    """Tell whether a model is a classifier (see the module docstring).

    Args:
        header: Model header.
        class_count: Number of class names.

    Returns:
        ``True`` for task ``classify``, or no task and a ``[1, classes]`` first output.
    """
    task = header.metadata.get("task")
    if task is not None:
        return task == CLASSIFY_TASK
    dims = header.outputs[0].dims if header.outputs else None
    if dims is None or len(dims) != CLASSIFIER_OUTPUT_RANK:
        return False
    batch, classes = fixed(dims[0]), fixed(dims[1])
    return batch in (None, 1) and classes in (None, class_count)


def check_classifier_output(header: OnnxHeader, class_count: int) -> str:
    """Check that the first output can hold one score per class.

    Args:
        header: Model header.
        class_count: Number of classes.

    Returns:
        ``class_scores``.

    Raises:
        ModelError: ``model_invalid`` when there is no output, its rank is not 2 or its fixed class
            dimension differs from the class count.
    """
    if not header.outputs:
        raise invalid("the model has no output")
    dims = header.outputs[0].dims
    if dims is None:
        return HEAD_CLASS_SCORES
    if len(dims) != CLASSIFIER_OUTPUT_RANK:
        raise invalid(f"the model output has rank {len(dims)}, a classifier output is [batch, classes]")
    classes = fixed(dims[1])
    if classes is not None and classes != class_count:
        raise invalid(
            f"the model output {list(dims)} does not hold {class_count} class scores", classes=class_count
        )
    return HEAD_CLASS_SCORES


def first_output_dims(header: OnnxHeader) -> tuple[Dimension, ...] | None:
    """Return the dimensions of the first output.

    Args:
        header: Model header.

    Returns:
        The dimensions, or ``None`` when the model has no output or its first output has no known rank.
    """
    if not header.outputs or header.outputs[0].dims is None:
        return None
    return tuple(header.outputs[0].dims)


def is_segmenter(header: OnnxHeader) -> bool:
    """Tell whether a model is a semantic segmenter (see the module docstring).

    Args:
        header: Model header.

    Returns:
        ``True`` for task ``segment`` with a first output that is not rank 3, or no task and a rank-4
        first output.

    Raises:
        ModelError: ``model_task_unsupported`` for task ``segment`` with a rank-3 first output (a YOLO-seg
            instance segmentation export).
    """
    task = header.metadata.get("task")
    dims = first_output_dims(header)
    if task is None:
        return dims is not None and len(dims) == SEGMENTER_OUTPUT_RANK
    if task != SEGMENT_TASK:
        return False
    if dims is not None and len(dims) == OUTPUT_RANK:
        raise ModelError(
            ModelErrorCode.MODEL_TASK_UNSUPPORTED,
            "the model is a YOLO instance segmentation model (task 'segment' with a detection head); "
            "instance segmentation models cannot be imported yet",
            {"task": task},
        )
    return True


def check_segmenter_output(header: OnnxHeader, class_count: int) -> str:
    """Check that the first output can hold one score per class for every pixel.

    Args:
        header: Model header.
        class_count: Number of classes.

    Returns:
        ``class_map``.

    Raises:
        ModelError: ``model_invalid`` when there is no output, its rank is not 4, its fixed batch is not 1
            or its fixed class dimension differs from the class count.
    """
    if not header.outputs:
        raise invalid("the model has no output")
    dims = first_output_dims(header)
    if dims is None:
        return HEAD_CLASS_MAP
    if len(dims) != SEGMENTER_OUTPUT_RANK:
        raise invalid(
            f"the model output has rank {len(dims)}, a segmentation output is [batch, classes, height, width]"
        )
    batch, classes = fixed(dims[0]), fixed(dims[1])
    if batch not in (None, 1) or (classes is not None and classes != class_count):
        raise invalid(
            f"the model output {list(dims)} does not hold {class_count} class scores per pixel for one image",
            classes=class_count,
        )
    return HEAD_CLASS_MAP


def check_text_query_outputs(header: OnnxHeader, class_count: int) -> str:
    """Check the ``logits`` and ``pred_boxes`` outputs of a zero-shot detector.

    Args:
        header: Model header.
        class_count: Number of vocabulary prompts.

    Returns:
        ``text_queries``.

    Raises:
        ModelError: ``model_invalid`` when an output is missing, is not of rank 3, or has a fixed last
            dimension other than the prompt count (``logits``) or 4 (``pred_boxes``).
    """
    outputs = {tensor.name: tensor for tensor in header.outputs}
    for name, size in ((LOGITS_OUTPUT, class_count), (BOXES_OUTPUT, BOX_VALUES)):
        tensor = outputs.get(name)
        if tensor is None:
            raise invalid(
                f"a zero-shot detector has outputs {LOGITS_OUTPUT!r} and {BOXES_OUTPUT!r}; no {name!r}"
            )
        if tensor.dims is None:
            continue
        last = fixed(tensor.dims[-1]) if tensor.dims else None
        if len(tensor.dims) != OUTPUT_RANK or last not in (None, size):
            raise invalid(
                f"the model output {name!r} {list(tensor.dims)} is not [batch, boxes, {size}]",
                classes=class_count,
            )
    return HEAD_TEXT_QUERIES


def inspect_zero_shot(header: OnnxHeader, class_names: Sequence[str] | None) -> ModelFacts:
    """Check a zero-shot detector and read its facts.

    Args:
        header: Model header.
        class_names: Names given at import, if any.

    Returns:
        Input size, vocabulary, ``text_queries`` head and ``zero_shot_detection`` task.

    Raises:
        ModelError: ``model_invalid`` for a non-square input or unusable outputs, and the errors of
            ``choose_class_names``.
    """
    width, height = input_size(header)
    if width != height:
        raise invalid(f"a zero-shot detector has a square input, this one is {width}x{height}")
    names = choose_class_names(header, class_names)
    head = check_text_query_outputs(header, len(names))
    return ModelFacts(width, height, names, head, TASK_ZERO_SHOT_DETECTION)


def inspect_model(header: OnnxHeader, class_names: Sequence[str] | None) -> ModelFacts:
    """Check a model and read what its model block needs.

    Args:
        header: Model header.
        class_names: Names given at import, if any.

    Returns:
        Input size, class names, head kind and task.

    Raises:
        ModelError: With a ``model_*`` code (or ``validation_error`` for the names) when no block can
            run the model.
    """
    if header.external_data:
        raise invalid("models with weights in separate files are not supported; export one file")
    task = header.metadata.get("task")
    if task is not None and task not in KNOWN_TASKS:
        raise ModelError(
            ModelErrorCode.MODEL_TASK_UNSUPPORTED,
            f"the model task is {task!r}; only detection, classification, semantic segmentation and"
            " zero-shot detection models"
            " can be imported",
            {"task": task},
        )
    if task == ZERO_SHOT_TASK:
        return inspect_zero_shot(header, class_names)
    width, height = input_size(header)
    names = choose_class_names(header, class_names)
    if is_segmenter(header):
        head = check_segmenter_output(header, len(names))
        return ModelFacts(width, height, names, head, TASK_SEMANTIC_SEGMENTATION)
    if is_classifier(header, len(names)):
        head = check_classifier_output(header, len(names))
        return ModelFacts(width, height, names, head, TASK_CLASSIFICATION)
    head = check_output(header, len(names))
    return ModelFacts(input_width=width, input_height=height, class_names=names, head=head)
