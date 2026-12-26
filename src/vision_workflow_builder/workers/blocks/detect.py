"""Executor of the Detect block in the ``workflow.run`` worker: ONNX Runtime on CPU.

``OnnxDetect`` keeps the specification, parameters and validation of ``workflow.blocks.detect.Detect``
and replaces its ``run``: it opens the item image, cuts each frame out of it (the whole image, or
every tile or crop of the optional ``tiles`` and ``crops`` inputs), letterboxes the frame to the model
input, runs the session (``onnx_sessions.SESSIONS``, one per model version and process), decodes the
YOLO head, applies NMS (not for an end-to-end head, whose rows already went through NMS in the
graph), maps the boxes back to the frame and builds the detections with the pure
``frame_detections``. Each detection keeps its frame's transform chain, so Stitch maps tile boxes to
the original image.

What the worker knows comes from its input (``ModelRuntime`` in ``model_runtime.py``, which also reads
the pixels: the ``image`` input must be a whole stored image and a frame a whole-pixel window of it).
No code was copied from karemdm/activelabel or karemdm/continuous-learning.
"""

from collections.abc import Mapping, Sequence

import numpy as np
from PIL import Image

from vision_workflow_builder.workers.blocks.model_runtime import (
    ModelFile,
    ModelRuntime,
    cut_frame,
    failure,
    load_source,
)
from vision_workflow_builder.workers.blocks.onnx_sessions import SESSIONS, ModelLoadError, SessionCache
from vision_workflow_builder.workers.blocks.yolo import (
    HEAD_END_TO_END,
    OutputLayoutError,
    decode,
    decode_end_to_end,
    keep_labels,
    letterbox,
    survivors,
    to_frame,
)
from vision_workflow_builder.workflow.blocks.detect import (
    Detect,
    DetectParams,
    detection_frames,
    frame_detections,
)
from vision_workflow_builder.workflow.geometry import Box
from vision_workflow_builder.workflow.ports import (
    Detection,
    DetectionsValue,
    ImageValue,
    PortValueBase,
)
from vision_workflow_builder.workflow.spec import BlockContext

FLOAT16_INPUT = "tensor(float16)"
BLOCK_NAME = "Detect"


class OnnxDetect(Detect):
    """The Detect block with its CPU executor."""

    def __init__(self, runtime: ModelRuntime | None = None, sessions: SessionCache = SESSIONS) -> None:
        """Create the executor.

        Args:
            runtime: Models, images and class sets of the run; empty by default.
            sessions: Session cache (the process cache by default).
        """
        self._runtime = runtime or ModelRuntime()
        self._sessions = sessions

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
        source = load_source(self._runtime, image, context.node_id, BLOCK_NAME)
        class_ids = self._runtime.class_sets.get(context.node_id, ())
        keep = frozenset(params.classes)
        allowed = [
            number
            for number, class_id in enumerate(class_ids)
            if class_id is not None and (not keep or class_id in keep)
        ]
        detections: list[Detection] = []
        for index, frame in enumerate(frames):
            pixels = cut_frame(source, image, frame, context.node_id, BLOCK_NAME)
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
