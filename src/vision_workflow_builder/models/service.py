"""Import, list and resolve models: the model registry of the workspace.

An import reads a local ``.onnx`` file, checks that a model block (Detect, Classify, Semantic
segmentation) can run it (``models/inspection.py``), stores the file as a content-addressed blob and
writes one row. The SHA-256 of the file is the model
**version**: it names the blob and enters the cache key of every block that runs the model, so a
different file is always a different version and never reuses cached outputs.

Import roots: the path is checked exactly like a data import source, with the same helpers
(``check_lexically``, ``check_inside_roots`` in ``tasks/importing.py``): absolute text without ``..``,
UNC, device or reserved names, then the resolved real path (symlinks followed) must be an existing regular
file with the ``.onnx`` suffix and at most ``MAX_MODEL_BYTES``. No root restriction is applied by default
(decision of issue #103): the app is local and single-user, so the person who picks a path already has
that file-system access, and the data imports work the same way. ``get_model_roots`` in
``web/api/models.py`` (and ``get_import_roots`` for data) is the one place that would pass roots to the
service, which already enforces them on the typed and the resolved path. If the app were ever served to
other users, both imports would have to read an administrator-configured list of roots there (or replace
the path by an upload), since a typed server path would otherwise expose any file the server can read.

``run_models`` turns the model nodes (Detect, Classify, Semantic segmentation, Zero-shot detect) of a
workflow document into what the ``workflow.run`` worker needs: the model version of each node (cache keys)
and, per model id, the blob path, input size, class count and names (a zero-shot detector's prompts), head
kind and task.
"""

from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from vision_workflow_builder.models.errors import ModelError, ModelErrorCode
from vision_workflow_builder.models.inspection import ModelFacts, inspect_model
from vision_workflow_builder.models.onnx_header import OnnxFormatError, read_onnx_header
from vision_workflow_builder.projects.service import map_page
from vision_workflow_builder.projects.validation import clean_name
from vision_workflow_builder.storage.blobs import BlobStore
from vision_workflow_builder.storage.engine import FOLD_FUNCTION, fold_text
from vision_workflow_builder.storage.ids import new_id
from vision_workflow_builder.storage.model_tables import ModelRecord
from vision_workflow_builder.storage.pagination import DEFAULT_LIMIT, Page, paginate
from vision_workflow_builder.tasks.importing import check_inside_roots, check_lexically

ONNX_SUFFIX = ".onnx"
MAX_MODEL_BYTES = 2 * 1024**3
"""Largest model file accepted: protobuf messages cannot exceed 2 GiB."""
ONNX_FORMAT = "onnx"
MODEL_BLOCK_TYPES = frozenset({"detect", "classify", "segment_semantic", "zero_shot_detect"})
"""Block types whose ``model_id`` names a model of the registry."""
MODEL_PARAM = "model_id"
SORT_KEYS = {"name": ModelRecord.name, "created_at": ModelRecord.created_at}


@dataclass(frozen=True)
class ModelView:
    """An imported model as clients see it.

    Attributes:
        id: Identifier of the model.
        name: Display name.
        version: SHA-256 of the model file.
        task: ``detection``, ``classification``, ``semantic_segmentation`` or ``zero_shot_detection``.
        format: ``onnx``.
        input_width: Network input width in pixels.
        input_height: Network input height in pixels.
        class_names: Class names in model index order.
        head: ``raw``, ``end_to_end``, ``class_scores``, ``class_map`` or ``text_queries``
            (see ``core/model_heads.py``).
        size_bytes: File size.
        created_at: When it was imported.
    """

    id: str
    name: str
    version: str
    task: str
    format: str
    input_width: int
    input_height: int
    class_names: tuple[str, ...]
    head: str
    size_bytes: int
    created_at: datetime


@dataclass(frozen=True)
class ModelImportSpec:
    """What to import.

    Attributes:
        path: Absolute path of a local ``.onnx`` file.
        name: Display name; defaults to the file name without extension.
        class_names: Class names in index order, required when the model does not store them.
    """

    path: str
    name: str | None = None
    class_names: tuple[str, ...] | None = None


def to_view(row: ModelRecord) -> ModelView:
    """Build the view of a model row.

    Args:
        row: Model row.

    Returns:
        The immutable view.
    """
    return ModelView(
        id=row.id,
        name=row.name,
        version=row.version,
        task=row.task,
        format=row.format,
        input_width=row.input_width,
        input_height=row.input_height,
        class_names=tuple(row.class_names),
        head=row.head,
        size_bytes=row.size_bytes,
        created_at=row.created_at,
    )


def path_error(detail: str) -> ModelError:
    """Build the error of an unusable model path.

    Args:
        detail: What is wrong.

    Returns:
        A ``validation_error`` for the ``path`` field.
    """
    return ModelError(ModelErrorCode.VALIDATION, detail, {"field": "path"})


def resolve_model_file(raw: str, allowed_roots: Sequence[Path] = ()) -> Path:
    """Check the path of a model file and resolve it.

    Args:
        raw: Path typed by the user.
        allowed_roots: Folders the file must be inside; empty allows any.

    Returns:
        The resolved path of an existing ``.onnx`` file of at most ``MAX_MODEL_BYTES``.

    Raises:
        AppError: With ``path_unsafe`` for unsafe text or a path outside the roots.
        ModelError: With ``validation_error`` when the path is relative, missing, not an ``.onnx`` file
            or too large.
    """
    check_lexically(raw)
    path = Path(raw)
    if not path.is_absolute():
        raise path_error("the path must be absolute")
    check_inside_roots(path, allowed_roots)
    if not path.is_file():
        raise path_error("the path is not an existing file")
    resolved = path.resolve()
    check_inside_roots(resolved, allowed_roots, resolved=True)  # a symlink may lead outside
    if resolved.suffix.lower() != ONNX_SUFFIX:
        raise path_error("only .onnx model files can be imported")
    if resolved.stat().st_size > MAX_MODEL_BYTES:
        raise path_error("the model file is larger than 2 GiB")
    return resolved


def inspect_model_bytes(data: bytes, class_names: Sequence[str] | None) -> ModelFacts:
    """Read and check a model file's content.

    Args:
        data: The ``.onnx`` file.
        class_names: Names given at import, if any.

    Returns:
        Input size, class names, head and task.

    Raises:
        ModelError: ``model_invalid`` when the bytes are not an ONNX model, or another ``model_*`` code
            when no block can run it.
    """
    try:
        header = read_onnx_header(data)
    except OnnxFormatError as error:
        raise ModelError(ModelErrorCode.MODEL_INVALID, f"the file is not an ONNX model: {error}") from error
    return inspect_model(header, class_names)


def load_model(session: Session, model_id: str) -> ModelRecord:
    """Load a model row.

    Args:
        session: Database session.
        model_id: Identifier of the model.

    Returns:
        The row.

    Raises:
        ModelError: ``model_not_found`` when it does not exist.
    """
    row = session.get(ModelRecord, model_id)
    if row is None:
        raise ModelError(ModelErrorCode.MODEL_NOT_FOUND, "model not found", {"model_id": model_id})
    return row


class ModelService:
    """Model registry operations on a database session."""

    def create(
        self, session: Session, name: str, version: str, size_bytes: int, facts: ModelFacts
    ) -> ModelView:
        """Write the row of a checked model whose file is already stored.

        Args:
            session: Write session.
            name: Display name (checked here).
            version: SHA-256 of the stored file.
            size_bytes: File size.
            facts: What inspection read.

        Returns:
            The new model.

        Raises:
            ModelError: ``model_already_imported`` (with the existing ``model_id``) for a known version.
            ProjectError: With ``validation_error`` for an unusable name.
        """
        existing = session.scalar(select(ModelRecord).where(ModelRecord.version == version))
        if existing is not None:
            raise ModelError(
                ModelErrorCode.MODEL_ALREADY_IMPORTED,
                "this model file is already imported",
                {"model_id": existing.id},
            )
        row = ModelRecord(
            id=new_id(),
            name=clean_name(name, "model"),
            version=version,
            task=facts.task,
            format=ONNX_FORMAT,
            input_width=facts.input_width,
            input_height=facts.input_height,
            class_names=list(facts.class_names),
            head=facts.head,
            size_bytes=size_bytes,
        )
        session.add(row)
        session.flush()
        return to_view(row)

    def get(self, session: Session, model_id: str) -> ModelView:
        """Read one model.

        Args:
            session: Read session.
            model_id: Identifier of the model.

        Returns:
            The model.
        """
        return to_view(load_model(session, model_id))

    def list_models(
        self,
        session: Session,
        *,
        sort: str = "created_at",
        descending: bool = False,
        limit: int = DEFAULT_LIMIT,
        cursor: str | None = None,
        q: str | None = None,
    ) -> Page:
        """List models with cursor pagination.

        Args:
            session: Read session.
            sort: ``name`` or ``created_at``.
            descending: Whether to sort in descending order.
            limit: Page size.
            cursor: Cursor of the previous page.
            q: Keep only models whose name contains this text, ignoring case and accents.

        Returns:
            A page of ``ModelView`` items.
        """
        query = select(ModelRecord)
        needle = fold_text((q or "").strip())
        if needle:
            query = query.where(
                getattr(func, FOLD_FUNCTION)(ModelRecord.name).contains(needle, autoescape=True)
            )
        page = paginate(
            session,
            query,
            id_column=ModelRecord.id,
            sortable=SORT_KEYS,
            sort=sort,
            descending=descending,
            limit=limit,
            cursor=cursor,
        )
        return map_page(page, to_view)


def create_and_follow(
    session: Session,
    name: str,
    version: str,
    size_bytes: int,
    facts: ModelFacts,
    on_created: Callable[[Session, ModelView], None] | None,
) -> ModelView:
    """Write the row of a stored model, then run the follow-up of the same transaction.

    Args:
        session: Write session.
        name: Display name.
        version: SHA-256 of the stored file.
        size_bytes: File size.
        facts: What inspection read.
        on_created: Follow-up that receives the session and the new model, or ``None``.

    Returns:
        The new model.
    """
    view = ModelService().create(session, name, version, size_bytes, facts)
    if on_created is not None:
        on_created(session, view)
    return view


def prepare_import(
    spec: ModelImportSpec, allowed_roots: Sequence[Path] = ()
) -> tuple[bytes, str, ModelFacts]:
    """Read and check a model file before anything is stored.

    Args:
        spec: The request.
        allowed_roots: Folders the file must be inside; empty allows any.

    Returns:
        The file content, the display name and the facts read from it.

    Raises:
        AppError: With ``path_unsafe`` for an unsafe path.
        ModelError: With a ``model_*`` code or ``validation_error`` when the file is refused.
        ProjectError: With ``validation_error`` for an unusable name.
    """
    path = resolve_model_file(spec.path, allowed_roots)
    name = clean_name(spec.name if spec.name is not None else path.stem, "model")
    data = path.read_bytes()
    return data, name, inspect_model_bytes(data, spec.class_names)


def import_model(
    blobs: BlobStore,
    write: Callable[[Callable[[Session], ModelView]], ModelView],
    spec: ModelImportSpec,
    allowed_roots: Sequence[Path] = (),
    on_created: Callable[[Session, ModelView], None] | None = None,
) -> ModelView:
    """Import a model file: check it, store it as a blob, then write its row.

    The blob is stored before the row, so a row never names a missing file; a refused row leaves at most
    a blob that an identical model already uses or that a later import of the same file reuses.

    Args:
        blobs: Blob store.
        write: Runs a callable on the single database writer and returns its result.
        spec: The request.
        allowed_roots: Folders the file must be inside; empty allows any.
        on_created: Runs in the same write transaction right after the row is written (a project import
            links the model here); an error it raises undoes the row.

    Returns:
        The new model.

    Raises:
        AppError: With ``path_unsafe`` for an unsafe path.
        ModelError: With a ``model_*`` code or ``validation_error`` when the file is refused.
        ProjectError: With ``validation_error`` for an unusable name, or whatever ``on_created`` raises.
    """
    data, name, facts = prepare_import(spec, allowed_roots)
    version = blobs.put(data)
    return write(lambda session: create_and_follow(session, name, version, len(data), facts, on_created))


def model_nodes(document: Mapping[str, Any]) -> dict[str, str]:
    """Find the model nodes of a document and the model each names.

    Model nodes are Detect, Classify, Semantic segmentation and Zero-shot detect.

    Args:
        document: A validated workflow document.

    Returns:
        Model id per node id (nodes without a model id are left out; validation reports them).
    """
    found: dict[str, str] = {}
    for node in document.get("nodes", []):
        block_type = str(node.get("block", "")).partition("@")[0]
        model_id = (node.get("params") or {}).get(MODEL_PARAM)
        if block_type in MODEL_BLOCK_TYPES and isinstance(model_id, str) and model_id:
            found[str(node["id"])] = model_id
    return found


def run_models(
    session: Session, blobs: BlobStore, document: Mapping[str, Any]
) -> tuple[dict[str, str], dict[str, dict[str, Any]]]:
    """Resolve the models a workflow run needs.

    Args:
        session: Read session.
        blobs: Blob store (gives the model file path).
        document: The workflow document.

    Returns:
        The model version per model node id, and per model id the worker's model entry
        ``{"path", "version", "input_width", "input_height", "class_count", "class_names", "head",
        "task"}``.

    Raises:
        ModelError: ``model_not_found`` when a node names an unknown model.
    """
    versions: dict[str, str] = {}
    models: dict[str, dict[str, Any]] = {}
    for node_id, model_id in model_nodes(document).items():
        row = load_model(session, model_id)
        versions[node_id] = row.version
        models[model_id] = {
            "path": str(blobs.path_for(row.version)),
            "version": row.version,
            "input_width": row.input_width,
            "input_height": row.input_height,
            "class_count": len(row.class_names),
            "class_names": list(row.class_names),
            "head": row.head,
            "task": row.task,
        }
    return versions, models
