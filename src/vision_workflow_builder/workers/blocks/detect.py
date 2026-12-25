"""Executor of the Detect block in the ``workflow.run`` worker: ONNX Runtime on CPU.

``OnnxDetect`` keeps the specification, parameters and validation of ``workflow.blocks.detect.Detect``
and replaces its ``run``: it opens the item image, letterboxes it to the model input, runs the session
(``onnx_sessions.SESSIONS``, one per model version and process), decodes the YOLO head, applies NMS,
maps the boxes back to the frame and builds the detections with the pure ``frame_detections``.

What the worker knows comes from its input (``DetectRuntime.from_params``): per model id the blob path,
version, input size and class count (``models.service.run_models`` on the server); the image file of
each item content hash; and the class set of each node in index order (``BlockContext`` holds it as an
unordered set). Only a whole stored image (an empty transform chain, as the Input block gives) can be
read for now; a transformed image or tiles need a pixel source that later blocks will add.
"""

from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Any

import numpy as np
from PIL import Image

from vision_workflow_builder.workers.blocks.onnx_sessions import SESSIONS, ModelLoadError, SessionCache
from vision_workflow_builder.workers.blocks.yolo import (
    OutputLayoutError,
    decode,
    letterbox,
    suppress,
    to_frame,
)
from vision_workflow_builder.workflow.blocks.detect import Detect, DetectParams, frame_detections
from vision_workflow_builder.workflow.errors import WorkflowError, WorkflowErrorCode
from vision_workflow_builder.workflow.geometry import Box
from vision_workflow_builder.workflow.graph import Workflow
from vision_workflow_builder.workflow.ports import DetectionsValue, ImageValue, PortValueBase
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
    """

    path: str
    version: str
    input_width: int
    input_height: int
    class_count: int


@dataclass(frozen=True)
class DetectRuntime:
    """What the Detect executor needs besides its parameters.

    Attributes:
        models: Models by model id.
        images: Image file by item content hash.
        class_sets: Class set of each node, in index order.
    """

    models: Mapping[str, ModelFile] = field(default_factory=dict)
    images: Mapping[str, str] = field(default_factory=dict)
    class_sets: Mapping[str, tuple[str, ...]] = field(default_factory=dict)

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
        with Image.open(path) as source:
            return source.convert("RGB")

    def infer(
        self, model: ModelFile, frame: Image.Image, params: DetectParams, node_id: str
    ) -> list[tuple[Box, int, float]]:
        """Run the network on one frame and return what it found, in frame pixels.

        Args:
            model: The model.
            frame: RGB frame.
            params: Validated parameters.
            node_id: Node id, for errors.

        Returns:
            ``(box, class index, score)`` per kept candidate, best first.

        Raises:
            WorkflowError: ``BLOCK_FAILED`` when the model cannot be loaded or its output is not a YOLO head.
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
            candidates = decode(output, model.class_count, params.score_threshold)
        except OutputLayoutError as error:
            raise failure(str(error), node_id) from error
        found: list[tuple[Box, int, float]] = []
        for index in suppress(candidates, params.iou_threshold, params.max_detections):
            box = to_frame(candidates.boxes[index], layout, frame.width, frame.height)
            if box is not None:
                found.append((box, int(candidates.labels[index]), float(candidates.scores[index])))
        return found

    def run(
        self, inputs: Mapping[str, PortValueBase], params: DetectParams, context: BlockContext
    ) -> Mapping[str, PortValueBase]:
        """Detect objects in the input image.

        Args:
            inputs: The ``image`` value.
            params: Validated parameters.
            context: Node id and classes.

        Returns:
            The ``detections`` value (empty for an empty image).

        Raises:
            WorkflowError: ``BLOCK_FAILED`` when the model is not given or cannot run.
        """
        image = inputs["image"]
        if not isinstance(image, ImageValue) or image.image is None:
            return {"detections": DetectionsValue()}
        model = self._runtime.models.get(params.model_id)
        if model is None:
            raise failure(f"model {params.model_id!r} was not given to the worker", context.node_id)
        frame = self.frame_image(image, context.node_id)
        found = self.infer(model, frame, params, context.node_id)
        detections = frame_detections(
            found,
            frame=image.transform,
            frame_index=0,
            class_ids=self._runtime.class_sets.get(context.node_id, ()),
            params=params,
            node_id=context.node_id,
        )
        return {"detections": DetectionsValue(items=detections)}
