"""Executor of the Semantic segmentation block in the ``workflow.run`` worker: ONNX Runtime on CPU.

``OnnxSegmentSemantic`` keeps the specification, parameters and validation of
``workflow.blocks.segment_semantic.SegmentSemantic`` and replaces its ``run``: it opens the item image
(``model_runtime.load_source``), cuts each frame out of it (the whole image, or every crop of the
optional ``crops`` input), fits the frame to the model input by the policy the model's metadata names
(``segmenter.segmenter_settings``, a stretch by default), runs the session (``onnx_sessions.SESSIONS``,
one per model version and process), turns the ``[1, classes, height, width]`` output into per-pixel
probabilities, takes them back onto the frame and the frame back to its place in the image
(``segmenter.frame_labels`` and ``paste``), and builds the output with the pure ``semantic_value``. A model
whose registry task is not ``semantic_segmentation`` fails the node (validation refuses it before a run;
this guards older documents).
No code was copied from karemdm/activelabel or karemdm/continuous-learning; the post-processing in
``segmenter.py`` is adapted from karemdm/activelabel (Apache-2.0).
"""

from collections.abc import Mapping
from typing import Any

import numpy as np
from PIL import Image

from vision_workflow_builder.workers.blocks.classifier import InputSettings, to_input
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
from vision_workflow_builder.workers.blocks.segmenter import (
    Maps,
    class_maps,
    class_runs,
    empty_labels,
    frame_labels,
    keep_classes,
    paste,
    pixel_probabilities,
    segmenter_settings,
)
from vision_workflow_builder.workers.blocks.yolo import OutputLayoutError
from vision_workflow_builder.workflow.blocks.classify import classification_frames
from vision_workflow_builder.workflow.blocks.detect import frame_window
from vision_workflow_builder.workflow.blocks.segment_semantic import (
    SegmentSemantic,
    SegmentSemanticParams,
    class_of,
    semantic_value,
)
from vision_workflow_builder.workflow.ports import ImageValue, PortValueBase, SemanticMaskValue
from vision_workflow_builder.workflow.spec import BlockContext

BLOCK_NAME = "Semantic segmentation"
TASK_SEMANTIC_SEGMENTATION = "semantic_segmentation"
"""Task of ``core/model_heads.py``; workers may not import ``core``, a test keeps them equal."""


class OnnxSegmentSemantic(SegmentSemantic):
    """The Semantic segmentation block with its CPU executor."""

    def __init__(self, runtime: ModelRuntime | None = None, sessions: SessionCache = SESSIONS) -> None:
        """Create the executor.

        Args:
            runtime: Models, images and class sets of the run; empty by default.
            sessions: Session cache (the process cache by default).
        """
        self._runtime = runtime or ModelRuntime()
        self._sessions = sessions

    def open_session(self, model: ModelFile, node_id: str) -> tuple[Any, InputSettings]:
        """Open the model's session and read its input settings.

        Args:
            model: The model.
            node_id: Node id, for errors.

        Returns:
            The session and the settings from its metadata.

        Raises:
            WorkflowError: ``BLOCK_FAILED`` when the model cannot be loaded.
        """
        try:
            session = self._sessions.get(model.version, model.path)
        except ModelLoadError as error:
            raise failure(f"{ModelLoadError.code}: {error}", node_id) from error
        return session, segmenter_settings(model_metadata(session))

    @staticmethod
    def probabilities(
        session: Any,  # noqa: ANN401 - onnxruntime ships no type information
        settings: InputSettings,
        model: ModelFile,
        frame: Image.Image,
        node_id: str,
    ) -> Maps:
        """Run the network on one frame and return its per-pixel class probabilities.

        Args:
            session: The ONNX Runtime session.
            settings: Resize policy and normalisation.
            model: The model.
            frame: RGB frame.
            node_id: Node id, for errors.

        Returns:
            ``(classes, grid height, grid width)`` probabilities over the whole network input.

        Raises:
            WorkflowError: ``BLOCK_FAILED`` when the output is not one map per class.
        """
        source = session.get_inputs()[0]
        tensor = to_input(frame, model.input_width, model.input_height, settings)
        feed = tensor.astype(np.float16) if source.type == FLOAT16_INPUT else tensor
        try:
            output = session.run(None, {source.name: feed})[0]
            return pixel_probabilities(class_maps(output, model.class_count))
        except OutputLayoutError as error:
            raise failure(str(error), node_id) from error

    def model_for(self, params: SegmentSemanticParams, node_id: str) -> ModelFile:
        """Find the node's model and check that it is a semantic segmenter.

        Args:
            params: Validated parameters.
            node_id: Node id, for errors.

        Returns:
            The model.

        Raises:
            WorkflowError: ``BLOCK_FAILED`` when the model was not given or is of another task.
        """
        model = self._runtime.models.get(params.model_id)
        if model is None:
            raise failure(f"model {params.model_id!r} was not given to the worker", node_id)
        if model.task != TASK_SEMANTIC_SEGMENTATION:
            raise failure(
                f"model {params.model_id!r} is a {model.task} model, not a semantic segmenter", node_id
            )
        return model

    def run(
        self, inputs: Mapping[str, PortValueBase], params: SegmentSemanticParams, context: BlockContext
    ) -> Mapping[str, PortValueBase]:
        """Segment the input image, or each of its crops, and map the classes back onto the image.

        Args:
            inputs: The ``image`` value and the optional ``crops`` value.
            params: Validated parameters.
            context: Node id and classes.

        Returns:
            The ``semantic_mask`` value over the whole image (empty for an empty image or no crop).

        Raises:
            WorkflowError: ``BLOCK_FAILED`` when the model is not given, is not a semantic segmenter or
                cannot run, or a crop cannot be cut from the image.
        """
        image = inputs["image"]
        if not isinstance(image, ImageValue) or image.image is None:
            return {"semantic_mask": SemanticMaskValue()}
        model = self.model_for(params, context.node_id)
        frames = classification_frames(inputs)
        if not frames:
            return {"semantic_mask": SemanticMaskValue()}
        source = load_source(self._runtime, image, context.node_id, BLOCK_NAME)
        session, settings = self.open_session(model, context.node_id)
        class_ids = self._runtime.class_sets.get(context.node_id, ())
        kept = np.array([class_of(class_ids, index) is not None for index in range(model.class_count)])
        found = empty_labels(image.image.width, image.image.height)
        for frame, _ in frames:
            pixels = cut_frame(source, image, frame, context.node_id, BLOCK_NAME)
            window = frame_window(image, frame)
            assert window is not None  # cut_frame refuses frames without a window
            maps = self.probabilities(session, settings, model, pixels, context.node_id)
            labels = frame_labels(
                maps, pixels.width, pixels.height, model.input_width, model.input_height, settings.resize
            )
            paste(found, keep_classes(labels, kept, params.min_score), window[0], window[1])
        return {"semantic_mask": semantic_value(class_runs(found), class_ids, params)}
