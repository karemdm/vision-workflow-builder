"""Executor of the Detect block in the ``workflow.run`` worker: ONNX Runtime on CPU.

``OnnxDetect`` keeps the specification, parameters and validation of ``workflow.blocks.detect.Detect``
and replaces its ``run``: it opens the item image, cuts each frame out of it (the whole image, or
every tile or crop of the optional ``tiles`` and ``crops`` inputs), letterboxes the frame to the model
input, runs the session (``onnx_sessions.SESSIONS``, one per model version and process), decodes the
YOLO head, applies NMS (not for an end-to-end head, whose rows already went through NMS in the
graph), maps the boxes back to the frame and builds the detections with the pure
``frame_detections``. Each detection keeps its frame's transform chain, so Stitch maps tile boxes to
the original image.

What the worker knows comes from its input (``DetectRuntime.from_params``): per model id the blob path,
version, input size and class count (``models.service.run_models`` on the server); the image file of
each item content hash; and the class set of each node in index order (``BlockContext`` holds it as an
unordered set). The ``image`` input must be a whole stored image (an empty transform chain, as the
Input block gives); a frame must be a whole-pixel window of it (``frame_window``), which is what Slice
and Crop record. No code was copied from karemdm/activelabel or karemdm/continuous-learning.
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

import numpy as np
from PIL import Image

from vision_workflow_builder.workers.blocks.onnx_sessions import SESSIONS, ModelLoadError, SessionCache
from vision_workflow_builder.workers.blocks.yolo import (
    HEAD_END_TO_END,
    HEAD_RAW,
    OutputLayoutError,
    decode,
    decode_end_to_end,
    keep_labels,
    letterbox,
    survivors,
    to_frame,
)
from vision_workflow_builder.workers.oriented_image import load_oriented
from vision_workflow_builder.workflow.blocks.detect import (
    Detect,
    DetectParams,
    detection_frames,
    frame_detections,
    frame_window,
)
from vision_workflow_builder.workflow.errors import WorkflowError, WorkflowErrorCode
from vision_workflow_builder.workflow.geometry import Box
from vision_workflow_builder.workflow.graph import Workflow
from vision_workflow_builder.workflow.ports import (
    Detection,
    DetectionsValue,
    ImageValue,
    PortValueBase,
    SubImage,
)
from vision_workflow_builder.workflow.spec import BlockContext

FLOAT16_INPUT = "tensor(float16)"


@dataclass(frozen=True)
class ModelFile:
    """A model the worker may run.

    Attributes:
        path: Model file (the blob named by the version).
        version: SHA-256 of the file; keys the session cache.
        input_width: Network input width.
        input_height: Network input height.
        class_count: Number of model classes.
        head: ``raw`` or ``end_to_end`` (see ``core/model_heads.py``).
    """

    path: str
    version: str
    input_width: int
    input_height: int
    class_count: int
    head: str = HEAD_RAW


@dataclass(frozen=True)
class DetectRuntime:
    """What the Detect executor needs besides its parameters.

    Attributes:
        models: Models by model id.
        images: Image file by item content hash.
        class_sets: Class set of each node, in index order (``None``: model class not used).
    """

    models: Mapping[str, ModelFile] = field(default_factory=dict)
    images: Mapping[str, str] = field(default_factory=dict)
    class_sets: Mapping[str, tuple[str | None, ...]] = field(default_factory=dict)

    @classmethod
    def from_params(cls, params: Mapping[str, Any], workflow: Workflow) -> "DetectRuntime":
        """Build the runtime from the worker input.

        Args:
            params: Worker parameters (``models`` and ``items``).
            workflow: The loaded workflow (class sets).

        Returns:
            The runtime.

        Raises:
            ValueError: When a model entry is malformed.
        """
        models: dict[str, ModelFile] = {}
        for model_id, entry in (params.get("models") or {}).items():
            try:
                models[str(model_id)] = ModelFile(
                    path=str(entry["path"]),
                    version=str(entry["version"]),
                    input_width=int(entry["input_width"]),
                    input_height=int(entry["input_height"]),
                    class_count=int(entry["class_count"]),
                    head=str(entry.get("head", HEAD_RAW)),
                )
            except (KeyError, TypeError, ValueError) as error:
                raise ValueError(f"invalid model entry {model_id!r}: {error}") from error
        images = {
            str(item["content_hash"]): str(item["path"])
            for item in params.get("items") or []
            if isinstance(item, dict) and "content_hash" in item and "path" in item
        }
        class_sets = {node.id: tuple(node.class_set or ()) for node in workflow.nodes}
        return cls(models=models, images=images, class_sets=class_sets)


def failure(message: str, node_id: str) -> WorkflowError:
    """Build the error of a Detect node that cannot run.

    Args:
        message: What is wrong.
        node_id: Node id.

    Returns:
        A ``BLOCK_FAILED`` error.
    """
    return WorkflowError(WorkflowErrorCode.BLOCK_FAILED, message, node_id=node_id)


class OnnxDetect(Detect):
    """The Detect block with its CPU executor."""

    def __init__(self, runtime: DetectRuntime | None = None, sessions: SessionCache = SESSIONS) -> None:
        """Create the executor.

        Args:
            runtime: Models, images and class sets of the run; empty by default.
            sessions: Session cache (the process cache by default).
        """
        self._runtime = runtime or DetectRuntime()
        self._sessions = sessions

    def frame_image(self, image: ImageValue, node_id: str) -> Image.Image:
        """Load the pixels of the input image.

        Args:
            image: A non-empty image value.
            node_id: Node id, for errors.

        Returns:
            The RGB image.

        Raises:
            WorkflowError: ``BLOCK_FAILED`` for a transformed image or an unknown item.
        """
        assert image.image is not None
        path = self._runtime.images.get(image.image.content_hash)
        if not image.transform.is_identity or path is None:
            raise failure("Detect can only read a whole stored image for now", node_id)
        return load_oriented(path).convert("RGB")

    def cut_frame(self, source: Image.Image, image: ImageValue, frame: SubImage, node_id: str) -> Image.Image:
        """Cut one frame (tile, crop or the whole image) out of the image pixels.

        Args:
            source: RGB pixels of the input image.
            image: The input image value.
            frame: The frame to cut.
            node_id: Node id, for errors.

        Returns:
            The RGB frame.

        Raises:
            WorkflowError: ``BLOCK_FAILED`` when the frame is not a whole-pixel window of the image.
        """
        window = frame_window(image, frame)
        if window is None:
            raise failure("Detect can only read a tile or crop cut from its image by whole pixels", node_id)
        if window == (0, 0, source.width, source.height):
            return source
        return source.crop(window)

    def infer(
        self, model: ModelFile, frame: Image.Image, params: DetectParams, allowed: Sequence[int], node_id: str
    ) -> list[tuple[Box, int, float]]:
        """Run the network on one frame and return what it found, in frame pixels.

        Args:
            model: The model.
            frame: RGB frame.
            params: Validated parameters.
            allowed: Model class indexes to keep, applied before NMS and the limit so
                ``max_detections`` counts only the boxes that stay.
            node_id: Node id, for errors.

        Returns:
            ``(box, class index, score)`` per kept candidate, best first.

        Raises:
            WorkflowError: ``BLOCK_FAILED`` when the model cannot be loaded or its output does not match
                its head kind.
        """
        try:
            session = self._sessions.get(model.version, model.path)
        except ModelLoadError as error:
            raise failure(f"{ModelLoadError.code}: {error}", node_id) from error
        tensor, layout = letterbox(frame, model.input_width, model.input_height)
        source = session.get_inputs()[0]
        if source.type == FLOAT16_INPUT:
            tensor = tensor.astype(np.float16)
        output = session.run(None, {source.name: tensor})[0]
        try:
            read = decode_end_to_end if model.head == HEAD_END_TO_END else decode
            candidates = read(output, model.class_count, params.score_threshold)
        except OutputLayoutError as error:
            raise failure(str(error), node_id) from error
        candidates = keep_labels(candidates, allowed)
        found: list[tuple[Box, int, float]] = []
        for index in survivors(candidates, model.head, params.iou_threshold, params.max_detections):
            box = to_frame(candidates.boxes[index], layout, frame.width, frame.height)
            if box is not None:
                found.append((box, int(candidates.labels[index]), float(candidates.scores[index])))
        return found

    def run(
        self, inputs: Mapping[str, PortValueBase], params: DetectParams, context: BlockContext
    ) -> Mapping[str, PortValueBase]:
        """Detect objects in the input image, or in each of its tiles or crops.

        Args:
            inputs: The ``image`` value and the optional ``tiles`` and ``crops`` values.
            params: Validated parameters.
            context: Node id and classes.

        Returns:
            The ``detections`` value, frame by frame (empty for an empty image or no frame).

        Raises:
            WorkflowError: ``BLOCK_FAILED`` when the model is not given or cannot run, or a frame
                cannot be cut from the image.
        """
        image = inputs["image"]
        if not isinstance(image, ImageValue) or image.image is None:
            return {"detections": DetectionsValue()}
        model = self._runtime.models.get(params.model_id)
        if model is None:
            raise failure(f"model {params.model_id!r} was not given to the worker", context.node_id)
        frames = detection_frames(inputs)
        if not frames:
            return {"detections": DetectionsValue()}
        source = self.frame_image(image, context.node_id)
        class_ids = self._runtime.class_sets.get(context.node_id, ())
        keep = frozenset(params.classes)
        allowed = [
            number
            for number, class_id in enumerate(class_ids)
            if class_id is not None and (not keep or class_id in keep)
        ]
        detections: list[Detection] = []
        for index, frame in enumerate(frames):
            pixels = self.cut_frame(source, image, frame, context.node_id)
            detections.extend(
                frame_detections(
                    self.infer(model, pixels, params, allowed, context.node_id),
                    frame=frame.transform,
                    frame_index=index,
                    class_ids=class_ids,
                    params=params,
                    node_id=context.node_id,
                )
            )
        return {"detections": DetectionsValue(items=tuple(detections))}
