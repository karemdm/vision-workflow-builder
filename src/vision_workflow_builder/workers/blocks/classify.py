"""Executor of the Classify block in the ``workflow.run`` worker: ONNX Runtime on CPU.

``OnnxClassify`` keeps the specification, parameters and validation of
``workflow.blocks.classify.Classify`` and replaces its ``run``: it opens the item image
(``model_runtime.load_source``), cuts each frame out of it (the whole image, or every crop of the
optional ``crops`` input), fits the frame to the model input by the policy the model's metadata names
(``classifier.input_settings``, a centre crop by default), runs the session (``onnx_sessions.SESSIONS``,
one per model version and process), turns the ``[1, classes]`` output into probabilities and builds the
classification with the pure ``frame_classification``. A model whose registry task is not
``classification`` fails the node (validation refuses it before a run; this guards older documents).
No code was copied from karemdm/activelabel or karemdm/continuous-learning; the pre- and
post-processing in ``classifier.py`` is adapted from karemdm/activelabel (Apache-2.0).
"""

from collections.abc import Mapping, Sequence

import numpy as np
from PIL import Image

from vision_workflow_builder.workers.blocks.classifier import (
    class_scores,
    input_settings,
    probabilities,
    to_input,
)
from vision_workflow_builder.workers.blocks.detect import FLOAT16_INPUT
from vision_workflow_builder.workers.blocks.model_runtime import (
    ModelFile,
    ModelRuntime,
    cut_frame,
    failure,
    load_source,
)
from vision_workflow_builder.workers.blocks.onnx_sessions import SESSIONS, ModelLoadError, SessionCache
from vision_workflow_builder.workers.blocks.yolo import OutputLayoutError
from vision_workflow_builder.workflow.blocks.classify import (
    Classify,
    ClassifyParams,
    classification_frames,
    frame_classification,
)
from vision_workflow_builder.workflow.ports import (
    Classification,
    ClassificationsValue,
    ImageValue,
    PortValueBase,
)
from vision_workflow_builder.workflow.spec import BlockContext

BLOCK_NAME = "Classify"
TASK_CLASSIFICATION = "classification"
"""Task of ``core/model_heads.py``; workers may not import ``core``, a test keeps them equal."""


def model_metadata(session: object) -> dict[str, str]:
    """Read the custom metadata of an ONNX Runtime session.

    Args:
        session: The session (a test double may have no ``get_modelmeta``).

    Returns:
        The metadata entries; empty when the session gives none.
    """
    reader = getattr(session, "get_modelmeta", None)
    if reader is None:
        return {}
    found = getattr(reader(), "custom_metadata_map", None) or {}
    return {str(key): str(value) for key, value in dict(found).items()}


class OnnxClassify(Classify):
    """The Classify block with its CPU executor."""

    def __init__(self, runtime: ModelRuntime | None = None, sessions: SessionCache = SESSIONS) -> None:
        """Create the executor.

        Args:
            runtime: Models, images and class sets of the run; empty by default.
            sessions: Session cache (the process cache by default).
        """
        self._runtime = runtime or ModelRuntime()
        self._sessions = sessions

    def scores(self, model: ModelFile, frames: Sequence[Image.Image], node_id: str) -> list[np.ndarray]:
        """Run the network on each frame and return the probabilities of every model class.

        Args:
            model: The model.
            frames: RGB frames.
            node_id: Node id, for errors.

        Returns:
            One probability vector per frame, in model index order.

        Raises:
            WorkflowError: ``BLOCK_FAILED`` when the model cannot be loaded or its output is not one
                score per class.
        """
        try:
            session = self._sessions.get(model.version, model.path)
        except ModelLoadError as error:
            raise failure(f"{ModelLoadError.code}: {error}", node_id) from error
        settings = input_settings(model_metadata(session))
        source = session.get_inputs()[0]
        found: list[np.ndarray] = []
        for frame in frames:
            tensor = to_input(frame, model.input_width, model.input_height, settings)
            feed = tensor.astype(np.float16) if source.type == FLOAT16_INPUT else tensor
            try:
                found.append(
                    probabilities(class_scores(session.run(None, {source.name: feed})[0], model.class_count))
                )
            except OutputLayoutError as error:
                raise failure(str(error), node_id) from error
        return found

    def run(
        self, inputs: Mapping[str, PortValueBase], params: ClassifyParams, context: BlockContext
    ) -> Mapping[str, PortValueBase]:
        """Classify the input image, or each of its crops.

        Args:
            inputs: The ``image`` value and the optional ``crops`` value.
            params: Validated parameters.
            context: Node id and classes.

        Returns:
            The ``classifications`` value, one per frame (empty for an empty image or no crop).

        Raises:
            WorkflowError: ``BLOCK_FAILED`` when the model is not given, is not a classifier or cannot
                run, or a crop cannot be cut from the image.
        """
        image = inputs["image"]
        if not isinstance(image, ImageValue) or image.image is None:
            return {"classifications": ClassificationsValue()}
        model = self._runtime.models.get(params.model_id)
        if model is None:
            raise failure(f"model {params.model_id!r} was not given to the worker", context.node_id)
        if model.task != TASK_CLASSIFICATION:
            raise failure(
                f"model {params.model_id!r} is a {model.task} model, not a classifier", context.node_id
            )
        frames = classification_frames(inputs)
        if not frames:
            return {"classifications": ClassificationsValue()}
        source = load_source(self._runtime, image, context.node_id, BLOCK_NAME)
        pixels = [cut_frame(source, image, frame, context.node_id, BLOCK_NAME) for frame, _ in frames]
        class_ids = self._runtime.class_sets.get(context.node_id, ())
        items: list[Classification] = [
            frame_classification(scores.tolist(), region_id=region_id, class_ids=class_ids, params=params)
            for scores, (_, region_id) in zip(
                self.scores(model, pixels, context.node_id), frames, strict=True
            )
        ]
        return {"classifications": ClassificationsValue(items=tuple(items))}
