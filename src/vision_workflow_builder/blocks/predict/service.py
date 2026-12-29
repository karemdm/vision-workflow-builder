"""The server side of the Predict block: run a project model over the items that reach it.

A Predict run submits today's ``workflow.run`` activity (docs/design/13-slice1-contracts.md §4, §5.2).
``launch`` reads the node's parameters from the run's ``input/input.json``, checks that the model is
linked to the project (a saved item graph may run without one: the graph names its own models), resolves
the item graph (the model's implicit graph, or a saved item graph version, the latest when no number is
given), lists the items of the upstream Import runs and queues the activity through
``prepare_document_run`` (``tasks/workflow_runs.py``). The resolved model (id and SHA-256), the graph
(mode, number and hash) and the dropped model classes are pinned in the activity's stored params, and
``collect`` copies them, with the worker's counts, into the run's ``outputs``; the activity's results
folder is the run's output artifact (13 §3).

Refusals, in the order they are checked: ``predict_no_model`` (no model with the implicit graph, or a
picked model the project does not use), ``predict_needs_graph`` (zero-shot model with the implicit
graph), ``predict_no_class_match`` (no model class names a project class), ``prediction_no_output`` (item
graph without an Output block), ``input_not_ready`` (no upstream run on ``items``) and
``predict_too_many_items`` (more than ``MAX_ITEMS_PER_RUN`` items, with the count and the limit in its
params). ``check`` makes the same checks before the run endpoint accepts a run (B8b); the item checks need
the upstream outputs, so they wait for the launch when an upstream block runs in the same plan.
No code was copied from karemdm/activelabel or karemdm/continuous-learning.
"""

from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from pydantic import ValidationError
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from vision_workflow_builder.activities.kinds import WORKFLOW_RUN_KIND
from vision_workflow_builder.activities.runner import ActivityRunner
from vision_workflow_builder.blocks.predict.errors import PredictError, PredictErrorCode
from vision_workflow_builder.blocks.predict.implicit_graph import implicit_document, map_classes, slot_for
from vision_workflow_builder.blocks.predict.params import ImplicitGraph, PredictParams, VersionGraph
from vision_workflow_builder.core.errors import AppError
from vision_workflow_builder.pipeline.launch import BlockOutcome, LaunchRequest
from vision_workflow_builder.projects.catalog import ClassCatalog
from vision_workflow_builder.projects.workflow_versions import WorkflowVersionService
from vision_workflow_builder.storage.blobs import BlobStore
from vision_workflow_builder.storage.model_tables import ModelRecord, ProjectModel
from vision_workflow_builder.storage.project_tables import Item, Task
from vision_workflow_builder.tasks.errors import TaskError, TaskErrorCode
from vision_workflow_builder.tasks.predictions import has_output_block, task_item_ids
from vision_workflow_builder.tasks.workflow_runs import (
    MAX_ITEMS_PER_RUN,
    RESULTS_DIR,
    checked_item_ids,
    prepare_document_run,
)
from vision_workflow_builder.tasks.workflow_tests import checked_draft
from vision_workflow_builder.workflow.blocks import builtin_registry
from vision_workflow_builder.workflow.registry import BlockRegistry

ITEMS_PORT = "items"
"""Input port of the items a Predict block runs on."""
TASK_IDS_OUTPUT = "task_ids"
"""Key of the tasks in the outputs of an upstream Import run."""
INPUT_NOT_READY = "input_not_ready"
"""Refusal code when no upstream run feeds the items input (13 §7.2)."""
PINNED_PARAMS = ("model", "graph", "dropped_classes", "item_count")
"""Activity params copied into the run summary."""
RESULT_COUNTS = ("items", "done", "failed")
"""Worker counts copied into the run summary."""


@dataclass(frozen=True)
class ResolvedGraph:
    """The item graph a run uses, pinned at run time.

    Attributes:
        document: Canonical workflow document.
        content_hash: Its ``workflow_hash``.
        mode: ``implicit`` or ``version``.
        number: Item graph version number, ``None`` for the implicit graph.
        dropped_classes: Model class names left out by the class mapping (implicit graph only).
    """

    document: dict[str, Any]
    content_hash: str
    mode: str
    number: int | None
    dropped_classes: tuple[str, ...] = ()

    def pin(self) -> dict[str, Any]:
        """Give the graph reference stored with the run.

        Returns:
            ``{"mode", "number", "hash"}``.
        """
        return {"mode": self.mode, "number": self.number, "hash": self.content_hash}


@dataclass(frozen=True)
class PreparedRun:
    """What ``launch`` submits.

    Attributes:
        summary: Activity params (the pinned model and graph, the dropped classes, the item count).
        run_input: The ``workflow.run`` worker input, written to the activity folder.
    """

    summary: dict[str, Any]
    run_input: dict[str, Any]


def read_params(run_input: Mapping[str, Any]) -> PredictParams:
    """Read the Predict parameters from a run's resolved-input snapshot.

    Args:
        run_input: ``input/input.json``; the node's parameters are under ``params``.

    Returns:
        The parameters (defaults when the snapshot has none).

    Raises:
        AppError: ``validation_error`` (field ``params``) when they do not validate.
    """
    try:
        return PredictParams.model_validate(run_input.get("params") or {})
    except ValidationError as error:
        raise AppError(
            "validation_error", {"field": "params"}, f"invalid Predict parameters: {error}"
        ) from error


def linked_model(session: Session, project_id: str, model_id: str | None) -> ModelRecord:
    """Load the model a run uses; it must be linked to the project.

    Args:
        session: Read session.
        project_id: Owning project.
        model_id: The ``model_id`` parameter.

    Returns:
        The model row.

    Raises:
        PredictError: ``predict_no_model`` without a model, or for a model the project does not use.
    """
    row = None
    if model_id is not None and session.get(ProjectModel, (project_id, model_id)) is not None:
        row = session.get(ModelRecord, model_id)
    if row is None:
        raise PredictError(
            PredictErrorCode.NO_MODEL, "pick a model of the project to run this block", {"model_id": model_id}
        )
    return row


def build_implicit_graph(
    session: Session, project_id: str, model: ModelRecord, registry: BlockRegistry
) -> ResolvedGraph:
    """Build, validate and hash the implicit graph of a model.

    Used by runs and by the read endpoint that gives the graph to the item graph editor ("Edit as graph").

    Args:
        session: Read session.
        project_id: Owning project (its classes).
        model: The model.
        registry: Item graph blocks the graph is validated against.

    Returns:
        The graph, with the model classes the mapping left out.

    Raises:
        PredictError: ``predict_needs_graph`` for a zero-shot model, ``predict_no_class_match`` when no
            model class names a project class.
    """
    slot_for(model.id, model.task)
    classes = [(view.id, view.name) for view in ClassCatalog().list_classes(session, project_id)]
    mapping = map_classes(model.class_names, classes)
    if not mapping.matched:
        raise PredictError(
            PredictErrorCode.NO_CLASS_MATCH,
            "none of the model's classes match the project's classes",
            {"model_id": model.id, "model_classes": list(model.class_names)},
        )
    document = implicit_document(model.id, model.task, mapping.class_set)
    canonical, digest = checked_draft(session, project_id, document, registry)
    return ResolvedGraph(canonical, digest, ImplicitGraph().mode, None, mapping.dropped)


def upstream_task_ids(request: LaunchRequest) -> list[str]:
    """List the tasks the upstream runs on the ``items`` input produced.

    Args:
        request: The run.

    Returns:
        Task ids in upstream order, each once.

    Raises:
        AppError: ``input_not_ready`` (with ``block_id``) when no upstream run feeds ``items``.
    """
    runs = [run for run in request.upstream if run.port == ITEMS_PORT]
    if not runs:
        raise AppError(INPUT_NOT_READY, {"block_id": request.block_id}, "no upstream run gives items")
    ids = [str(task_id) for run in runs for task_id in run.outputs.get(TASK_IDS_OUTPUT) or ()]
    return list(dict.fromkeys(ids))


def block_item_ids(session: Session, project_id: str, task_ids: Sequence[str]) -> list[str]:
    """List the items of the upstream tasks, task by task in position order.

    Args:
        session: Read session.
        project_id: Owning project; tasks of other projects (or deleted ones) are left out.
        task_ids: Upstream tasks, in order.

    Returns:
        The item ids, each once.

    Raises:
        PredictError: ``predict_too_many_items`` (with ``count`` and ``limit``) above the cap.
        TaskError: ``validation_error`` when the tasks hold no item.
    """
    found = set(session.scalars(select(Task.id).where(Task.project_id == project_id, Task.id.in_(task_ids))))
    kept = [task_id for task_id in task_ids if task_id in found]
    count = session.scalar(select(func.count(Item.id)).where(Item.task_id.in_(kept))) or 0
    if count > MAX_ITEMS_PER_RUN:
        raise PredictError(
            PredictErrorCode.TOO_MANY_ITEMS,
            f"{count} items reach this block, at most {MAX_ITEMS_PER_RUN} can run",
            {"count": count, "limit": MAX_ITEMS_PER_RUN},
        )
    return checked_item_ids([item_id for task_id in kept for item_id in task_item_ids(session, task_id)])


class PredictService:
    """Submits and collects Predict runs (``BlockService`` of ``pipeline/launch.py``)."""

    def __init__(
        self,
        session_factory: Callable[[], Session],
        runner: ActivityRunner,
        blobs: BlobStore,
        activities_dir: Path,
        registry: BlockRegistry | None = None,
    ) -> None:
        """Prepare the service.

        Args:
            session_factory: Opens read sessions.
            runner: Activity runner that queues the ``workflow.run`` activity.
            blobs: Blob store (item images and model files).
            activities_dir: Parent folder of the activity folders (the results are the run's output).
            registry: Item graph blocks the implicit graph is validated against; the built-in ones by default.
        """
        self._session_factory = session_factory
        self._runner = runner
        self._blobs = blobs
        self._activities_dir = activities_dir
        self._registry = registry or builtin_registry()

    @staticmethod
    def version_graph(session: Session, project_id: str, graph: VersionGraph) -> ResolvedGraph:
        """Read a saved item graph version, the latest when no number is given.

        Args:
            session: Read session.
            project_id: Owning project.
            graph: The ``graph`` parameter.

        Returns:
            The graph.

        Raises:
            ProjectError: ``workflow_version_not_found`` for an unknown version (or none saved).
            TaskError: ``prediction_no_output`` when the version has no Output block.
        """
        versions = WorkflowVersionService()
        number = graph.number
        version = (
            versions.latest(session, project_id)
            if number is None
            else versions.get(session, project_id, number)
        )
        document = version.document or {}
        if not has_output_block(document):
            raise TaskError(
                TaskErrorCode.PREDICTION_NO_OUTPUT,
                f"item graph version {version.number} has no Output block",
                {"version_number": version.number},
            )
        return ResolvedGraph(document, version.content_hash, graph.mode, version.number)

    def resolve(self, session: Session, request: LaunchRequest) -> tuple[ModelRecord | None, ResolvedGraph]:
        """Resolve the model and the item graph of a run.

        Args:
            session: Read session.
            request: The run.

        Returns:
            The model (``None`` for a saved item graph run without one) and the graph.

        Raises:
            AppError: ``validation_error``, ``predict_no_model``, ``predict_needs_graph``,
                ``predict_no_class_match``, ``workflow_version_not_found`` or ``prediction_no_output``.
        """
        params = read_params(request.run_input)
        if isinstance(params.graph, ImplicitGraph):
            model = linked_model(session, request.project_id, params.model_id)
            return model, build_implicit_graph(session, request.project_id, model, self._registry)
        picked = params.model_id is not None
        chosen = linked_model(session, request.project_id, params.model_id) if picked else None
        return chosen, self.version_graph(session, request.project_id, params.graph)

    def check(self, request: LaunchRequest, *, upstream_ready: bool) -> None:
        """Refuse a run before it is accepted (``CheckedBlockService``).

        Args:
            request: The run as it would be launched.
            upstream_ready: Whether the upstream runs are done, so the items can be counted.

        Raises:
            AppError: The refusals of ``resolve``; with ``upstream_ready``, also ``input_not_ready`` and
                ``predict_too_many_items``.
        """
        with self._session_factory() as session:
            self.resolve(session, request)
            if upstream_ready:
                block_item_ids(session, request.project_id, upstream_task_ids(request))

    def prepare(self, session: Session, request: LaunchRequest) -> PreparedRun:
        """Check a run and build what its activity needs.

        Args:
            session: Read session.
            request: The run.

        Returns:
            The activity params and the worker input.

        Raises:
            AppError: A refusal listed in the module docstring, or an error of ``prepare_document_run``.
        """
        model, graph = self.resolve(session, request)
        item_ids = block_item_ids(session, request.project_id, upstream_task_ids(request))
        run_input = prepare_document_run(
            session, self._blobs, request.project_id, graph.document, graph.content_hash, item_ids
        )
        summary = {
            "model": None if model is None else {"id": model.id, "sha256": model.version},
            "graph": graph.pin(),
            "dropped_classes": list(graph.dropped_classes),
            "workflow_version": graph.number,
            "workflow_hash": graph.content_hash,
            "item_count": len(item_ids),
        }
        return PreparedRun(summary, run_input)

    def launch(self, request: LaunchRequest) -> str:
        """Submit the ``workflow.run`` activity of a Predict run.

        Args:
            request: The run to start.

        Returns:
            The id of the submitted activity.

        Raises:
            AppError: When the run is refused (see the module docstring).
        """
        with self._session_factory() as session:
            prepared = self.prepare(session, request)
        activity = self._runner.submit(
            WORKFLOW_RUN_KIND,
            request.activity_params(prepared.summary),
            project_id=request.project_id,
            large_input=prepared.run_input,
        )
        return activity.id

    def collect(self, request: LaunchRequest, activity: Mapping[str, Any]) -> BlockOutcome:
        """Read what a done Predict activity produced.

        Args:
            request: The run, as it was launched.
            activity: The done activity as JSON values, with its params and result.

        Returns:
            ``{"activity_id", "summary"}`` (the pinned model and graph, the dropped classes and the worker
            counts) and the activity's results folder as the output artifact.
        """
        activity_id = str(activity["id"])
        params = activity.get("params") or {}
        result = activity.get("result") or {}
        summary = {key: params[key] for key in PINNED_PARAMS if key in params}
        summary.update({key: result[key] for key in RESULT_COUNTS if key in result})
        return BlockOutcome(
            {"activity_id": activity_id, "summary": summary},
            (self._activities_dir / activity_id / RESULTS_DIR,),
        )
