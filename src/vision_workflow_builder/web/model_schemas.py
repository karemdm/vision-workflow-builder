"""Request and response schemas of the model registry endpoints."""

from datetime import datetime
from typing import Annotated, Any

from pydantic import Field

from vision_workflow_builder.models.inspection import MAX_CLASS_NAME_LENGTH, MAX_CLASSES
from vision_workflow_builder.models.service import ModelImportSpec
from vision_workflow_builder.web.import_schemas import MAX_NAME_LENGTH, MAX_PATH_LENGTH
from vision_workflow_builder.web.schemas import StrictModel

# Loose caps that only stop absurd bodies early; the service answers with its own coded errors.
CLASS_NAME_CAP = MAX_CLASS_NAME_LENGTH * 10


class ModelImportRequest(StrictModel):
    """What to import.

    Attributes:
        path: Absolute path of a local ``.onnx`` file.
        name: Display name; defaults to the file name without extension.
        class_names: Class names in model index order; required when the model does not store them,
            and must match them when it does.
    """

    path: Annotated[str, Field(min_length=1, max_length=MAX_PATH_LENGTH)]
    name: Annotated[str, Field(max_length=MAX_NAME_LENGTH)] | None = None
    class_names: (
        Annotated[list[Annotated[str, Field(max_length=CLASS_NAME_CAP)]], Field(max_length=MAX_CLASSES)]
        | None
    ) = None

    def to_spec(self) -> ModelImportSpec:
        """Convert the body to the domain request.

        Returns:
            The import spec.
        """
        names = tuple(self.class_names) if self.class_names is not None else None
        return ModelImportSpec(path=self.path, name=self.name, class_names=names)


class ModelResponse(StrictModel):
    """An imported model.

    Attributes:
        id: Identifier of the model (what a model block's ``model_id`` names).
        name: Display name.
        version: SHA-256 of the model file; part of the cache key of every block that runs it.
        task: ``detection``, ``classification``, ``semantic_segmentation`` or ``zero_shot_detection``.
        format: ``onnx``.
        input_width: Network input width in pixels.
        input_height: Network input height in pixels.
        class_names: Class names in model index order.
        head: ``raw`` (YOLOv8-style output, NMS by the Detect block), ``end_to_end`` (NMS inside the model)
            ``class_scores`` (a classifier's ``[batch, classes]`` scores), ``class_map`` (a semantic
            segmenter's ``[batch, classes, height, width]`` scores) or ``text_queries`` (a zero-shot
            detector whose class names are its prompts).
        size_bytes: File size.
        created_at: Import time (UTC).
    """

    id: str
    name: str
    version: str
    task: str
    format: str
    input_width: int
    input_height: int
    class_names: list[str]
    head: str
    size_bytes: int
    created_at: datetime


class ImplicitGraphResponse(StrictModel):
    """The implicit item graph of a project model, as a canonical workflow document.

    Attributes:
        document: Input, the model step of the model's task (its class set mapped to the project's classes)
            and Output; the item graph editor opens it as an unsaved draft ("Edit as graph").
        content_hash: Its ``workflow_hash``, the same a run of the implicit graph pins.
        dropped_classes: Model class names no project class matches, in model index order.
    """

    document: dict[str, Any]
    content_hash: str
    dropped_classes: list[str]
