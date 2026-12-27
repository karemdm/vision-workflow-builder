"""Executor of the Zero-shot detect block in the ``workflow.run`` worker: ONNX Runtime on CPU.

``OnnxZeroShotDetect`` keeps the specification, parameters and validation of
``workflow.blocks.zero_shot_detect.ZeroShotDetect`` and replaces its ``run``: it maps the prompts to the
model's vocabulary (``text_queries.query_columns``) and queries only the prompts mapped to a class (so an
unused prompt never takes a box from a used one, and ``max_detections`` counts only kept boxes). It opens
the item image, cuts each frame out of it (the whole image, or every tile or crop), pads it to the
square input (``text_queries.square_input``), runs the session (``onnx_sessions.SESSIONS``, one per
model version and process), reads the ``logits`` and ``pred_boxes`` outputs for the chosen prompts
(``text_queries.decode_queries``), applies NMS per prompt (``yolo.suppress``), maps the boxes back to
the frame and builds the detections with Detect's pure ``frame_detections``, prompt ``i`` becoming the
node's ``class_set[i]``. A model whose registry task is not ``zero_shot_detection`` fails the node
(validation refuses it before a run; this guards older documents). GPU execution is tracked in #18.
No code was copied from karemdm/activelabel or karemdm/continuous-learning; the pre- and
post-processing in ``text_queries.py`` is adapted from karemdm/continuous-learning (Apache-2.0).
"""

from collections.abc import Mapping, Sequence

import numpy as np
from PIL import Image

from vision_workflow_builder.workers.blocks.classify import model_metadata
from vision_workflow_builder.workers.blocks.detect import FLOAT16_INPUT
from vision_workflow_builder.workers.blocks.model_runtime import (
    ModelFile,
    ModelRuntime,
    cut_frame,
    failure,
    load_source,
)
from vision_workflow_builder.workers.blocks.onnx_sessions import SESSIONS, ModelLoadError, SessionCache
from vision_workflow_builder.workers.blocks.text_queries import (
    decode_queries,
    normalisation,
    query_columns,
    square_input,
)
from vision_workflow_builder.workers.blocks.yolo import OutputLayoutError, suppress, to_frame
from vision_workflow_builder.workflow.blocks.detect import detection_frames, frame_detections
from vision_workflow_builder.workflow.blocks.zero_shot_detect import (
    ZeroShotDetect,
    ZeroShotDetectParams,
    detect_params,
)
from vision_workflow_builder.workflow.geometry import Box
from vision_workflow_builder.workflow.ports import Detection, DetectionsValue, ImageValue, PortValueBase
from vision_workflow_builder.workflow.spec import BlockContext

BLOCK_NAME = "Zero-shot detect"
TASK_ZERO_SHOT_DETECTION = "zero_shot_detection"
"""Task of ``core/model_heads.py``; workers may not import ``core``, a test keeps them equal."""
OUTPUT_NAMES = ["logits", "pred_boxes"]


class OnnxZeroShotDetect(ZeroShotDetect):
    """The Zero-shot detect block with its CPU executor."""

    def __init__(self, runtime: ModelRuntime | None = None, sessions: SessionCache = SESSIONS) -> None:
        """Create the executor.

        Args:
            runtime: Models, images and class sets of the run; empty by default.
            sessions: Session cache (the process cache by default).
        """
        self._runtime = runtime or ModelRuntime()
        self._sessions = sessions

    def infer(
        self,
        model: ModelFile,
        frame: Image.Image,
        columns: Sequence[int],
        params: ZeroShotDetectParams,
        node_id: str,
    ) -> list[tuple[Box, int, float]]:
        """Run the network on one frame and return what it found, in frame pixels.

        Args:
            model: The model.
            frame: RGB frame.
            columns: Vocabulary index of each prompt queried (the prompts mapped to a class).
            params: Validated parameters.
            node_id: Node id, for errors.

        Returns:
            ``(box, position in columns, score)`` per kept candidate, best first.

        Raises:
            WorkflowError: ``BLOCK_FAILED`` when the model cannot be loaded, lacks the ``logits`` or
                ``pred_boxes`` output, or its outputs do not match its vocabulary.
        """
        try:
            session = self._sessions.get(model.version, model.path)
        except ModelLoadError as error:
            raise failure(f"{ModelLoadError.code}: {error}", node_id) from error
        missing = sorted(set(OUTPUT_NAMES) - {output.name for output in session.get_outputs()})
        if missing:
            raise failure(
                f"the model has no output {missing[0]!r}; a zero-shot detector has logits and pred_boxes",
                node_id,
            )
        mean, std = normalisation(model_metadata(session))
        tensor, layout = square_input(frame, model.input_width, mean, std)
        source = session.get_inputs()[0]
        feed = tensor.astype(np.float16) if source.type == FLOAT16_INPUT else tensor
        logits, boxes = session.run(OUTPUT_NAMES, {source.name: feed})
        try:
            candidates = decode_queries(
                logits, boxes, columns, model.class_count, model.input_width, params.min_score
            )
        except OutputLayoutError as error:
            raise failure(str(error), node_id) from error
        found: list[tuple[Box, int, float]] = []
        for index in suppress(candidates, params.iou_threshold, params.max_detections):
            box = to_frame(candidates.boxes[index], layout, frame.width, frame.height)
            if box is not None:
                found.append((box, int(candidates.labels[index]), float(candidates.scores[index])))
        return found

    def run(
        self, inputs: Mapping[str, PortValueBase], params: ZeroShotDetectParams, context: BlockContext
    ) -> Mapping[str, PortValueBase]:
        """Detect what the prompts describe in the input image, or in each of its tiles or crops.

        Args:
            inputs: The ``image`` value and the optional ``tiles`` and ``crops`` values.
            params: Validated parameters.
            context: Node id and classes.

        Returns:
            The ``detections`` value, frame by frame (empty for an empty image, no frame or no prompt
            mapped to a class).

        Raises:
            WorkflowError: ``BLOCK_FAILED`` when the model is not given, is not a zero-shot detector,
                does not know a prompt or cannot run, or a frame cannot be cut from the image.
        """
        image = inputs["image"]
        if not isinstance(image, ImageValue) or image.image is None:
            return {"detections": DetectionsValue()}
        model = self._runtime.models.get(params.model_id)
        if model is None:
            raise failure(f"model {params.model_id!r} was not given to the worker", context.node_id)
        if model.task != TASK_ZERO_SHOT_DETECTION:
            raise failure(
                f"model {params.model_id!r} is a {model.task} model, not a zero-shot detector",
                context.node_id,
            )
        columns = query_columns(params.prompts, model.class_names)
        if columns is None:
            raise failure(
                f"model {params.model_id!r} does not know every prompt of the block", context.node_id
            )
        class_ids = self._runtime.class_sets.get(context.node_id, ())
        used = [
            position for position, class_id in enumerate(class_ids[: len(columns)]) if class_id is not None
        ]
        frames = detection_frames(inputs)
        if not frames or not used:
            return {"detections": DetectionsValue()}
        source = load_source(self._runtime, image, context.node_id, BLOCK_NAME)
        as_detect = detect_params(params)
        chosen = [columns[position] for position in used]
        detections: list[Detection] = []
        for index, frame in enumerate(frames):
            pixels = cut_frame(source, image, frame, context.node_id, BLOCK_NAME)
            found = self.infer(model, pixels, chosen, params, context.node_id)
            detections.extend(
                frame_detections(
                    [(box, used[label], score) for box, label, score in found],
                    frame=frame.transform,
                    frame_index=index,
                    class_ids=class_ids,
                    params=as_detect,
                    node_id=context.node_id,
                )
            )
        return {"detections": DetectionsValue(items=tuple(detections))}
