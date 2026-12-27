"""What the model block executors of the ``workflow.run`` worker share: models, images and frames.

``ModelRuntime.from_params`` reads the worker input: per model id the blob path, version, input size,
class count and names, head kind and task (``models.service.run_models`` on the server); the image file
of each item content hash; and the class set of each node in index order (``BlockContext`` holds it as an
unordered set). ``load_source`` opens the item image of a node's ``image`` input, which must be a whole
stored image (an empty transform chain, as the Input block gives); ``cut_frame`` cuts a tile or crop out
of it, which must be a whole-pixel window of the image (``frame_window``, what Slice and Crop record).
Moved out of ``workers/blocks/detect.py`` so every model block reads pixels the same way.
No code was copied from karemdm/activelabel or karemdm/continuous-learning.
"""

from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Any

from PIL import Image

from vision_workflow_builder.workers.blocks.yolo import HEAD_RAW
from vision_workflow_builder.workers.oriented_image import load_oriented
from vision_workflow_builder.workflow.blocks.detect import frame_window
from vision_workflow_builder.workflow.errors import WorkflowError, WorkflowErrorCode
from vision_workflow_builder.workflow.graph import Workflow
from vision_workflow_builder.workflow.ports import ImageValue, SubImage

TASK_DETECTION = "detection"
"""Task of ``core/model_heads.py``; workers may not import ``core``, a test keeps them equal."""


@dataclass(frozen=True)
class ModelFile:
    """A model the worker may run.

    Attributes:
        path: Model file (the blob named by the version).
        version: SHA-256 of the file; keys the session cache.
        input_width: Network input width.
        input_height: Network input height.
        class_count: Number of model classes.
        head: ``raw``, ``end_to_end``, ``class_scores``, ``class_map`` or ``text_queries``
            (see ``core/model_heads.py``).
        task: ``detection``, ``classification``, ``semantic_segmentation`` or ``zero_shot_detection``.
        class_names: Model classes in index order (a zero-shot detector's vocabulary); empty when the
            input does not give them.
    """

    path: str
    version: str
    input_width: int
    input_height: int
    class_count: int
    head: str = HEAD_RAW
    task: str = TASK_DETECTION
    class_names: tuple[str, ...] = ()


@dataclass(frozen=True)
class ModelRuntime:
    """What the model block executors need besides their parameters.

    Attributes:
        models: Models by model id.
        images: Image file by item content hash.
        class_sets: Class set of each node, in index order (``None``: model class not used).
    """

    models: Mapping[str, ModelFile] = field(default_factory=dict)
    images: Mapping[str, str] = field(default_factory=dict)
    class_sets: Mapping[str, tuple[str | None, ...]] = field(default_factory=dict)

    @classmethod
    def from_params(cls, params: Mapping[str, Any], workflow: Workflow) -> "ModelRuntime":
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
                    task=str(entry.get("task", TASK_DETECTION)),
                    class_names=tuple(str(name) for name in entry.get("class_names") or ()),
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
    """Build the error of a model node that cannot run.

    Args:
        message: What is wrong.
        node_id: Node id.

    Returns:
        A ``BLOCK_FAILED`` error.
    """
    return WorkflowError(WorkflowErrorCode.BLOCK_FAILED, message, node_id=node_id)


def load_source(runtime: ModelRuntime, image: ImageValue, node_id: str, block: str) -> Image.Image:
    """Load the pixels of a node's input image.

    Args:
        runtime: The run's images.
        image: A non-empty image value.
        node_id: Node id, for errors.
        block: Block name, for errors (``Detect``, ``Classify``, ``Semantic segmentation``).

    Returns:
        The RGB image, turned by its EXIF orientation.

    Raises:
        WorkflowError: ``BLOCK_FAILED`` for a transformed image or an unknown item.
    """
    assert image.image is not None
    path = runtime.images.get(image.image.content_hash)
    if not image.transform.is_identity or path is None:
        raise failure(f"{block} can only read a whole stored image for now", node_id)
    return load_oriented(path).convert("RGB")


def cut_frame(
    source: Image.Image, image: ImageValue, frame: SubImage, node_id: str, block: str
) -> Image.Image:
    """Cut one frame (tile, crop or the whole image) out of the image pixels.

    Args:
        source: RGB pixels of the input image.
        image: The input image value.
        frame: The frame to cut.
        node_id: Node id, for errors.
        block: Block name, for errors.

    Returns:
        The RGB frame.

    Raises:
        WorkflowError: ``BLOCK_FAILED`` when the frame is not a whole-pixel window of the image.
    """
    window = frame_window(image, frame)
    if window is None:
        raise failure(f"{block} can only read a tile or crop cut from its image by whole pixels", node_id)
    if window == (0, 0, source.width, source.height):
        return source
    return source.crop(window)
