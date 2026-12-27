"""Lazy conversion: turn a project made before the canvas into canvas v1 with adopted runs.

docs/design/13-slice1-contracts.md §6. The canvas calls ``POST /projects/{pid}/pipeline/convert`` once,
when the project has no canvas version. Conversion runs in one write transaction:

- the models the project's item graphs pin (the latest graph, and every graph a past prediction ran) are
  linked to the project (``project_models``), whether or not a canvas is made;
- a project without tasks gets no canvas (the canvas opens empty with its first-run cards);
- otherwise canvas v1 holds one Import block (``params.adopted = true``, no source) with one adopted
  ``done`` run whose ``outputs.task_ids`` lists every task and whose fingerprint v1 is computed, so the
  block is up to date;
- when the project also has an item graph or a past prediction run, a Predict block linked to Import
  runs the latest item graph version (with the first model that graph pins, if any) and every done
  ``workflow.run`` activity of the project becomes an adopted Predict run (fingerprint null, output
  artifact on the activity's results folder, ``output_removed`` when that folder is gone).

A project that already has a canvas version is left unchanged, so a second call changes nothing.
No code was copied from karemdm/activelabel or karemdm/continuous-learning (neither has a canvas).
"""

from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from vision_workflow_builder.activities.kinds import WORKFLOW_RUN_KIND
from vision_workflow_builder.activities.models import ActivityStatus
from vision_workflow_builder.blocks.import_data.manifest import MANIFEST as IMPORT_MANIFEST
from vision_workflow_builder.blocks.import_data.params import ImportParams
from vision_workflow_builder.blocks.import_data.service import TASK_IDS_OUTPUT
from vision_workflow_builder.blocks.predict.manifest import MANIFEST as PREDICT_MANIFEST
from vision_workflow_builder.blocks.predict.params import ImplicitGraph, PredictParams, VersionGraph
from vision_workflow_builder.models.project_links import latest_document, link_model
from vision_workflow_builder.models.service import model_nodes
from vision_workflow_builder.orchestration.run_files import (
    ArtifactLocation,
    ArtifactRole,
    record_artifact,
    refresh_sizes,
    unused_short_id,
)
from vision_workflow_builder.pipeline.document import PIPELINE_SCHEMA_VERSION
from vision_workflow_builder.pipeline.launch import BLOCK_RUN_PARAM
from vision_workflow_builder.pipeline.run_states import BlockRunKind, BlockRunState
from vision_workflow_builder.pipeline.staleness import fingerprint, fingerprint_parts, import_extra
from vision_workflow_builder.projects.pipeline_versions import PipelineVersionService
from vision_workflow_builder.projects.service import load_active_project
from vision_workflow_builder.storage.model_tables import ModelRecord
from vision_workflow_builder.storage.pipeline_tables import PipelineVersion
from vision_workflow_builder.storage.project_tables import Task
from vision_workflow_builder.storage.run_tables import BlockRun, BlockRunInput
from vision_workflow_builder.storage.tables import ActivityRecord
from vision_workflow_builder.storage.workflow_tables import WorkflowVersion
from vision_workflow_builder.tasks.workflow_runs import RESULTS_DIR
from vision_workflow_builder.workflow.hashing import hash_json

CONVERSION_NOTE = "Created from the project's data"
"""Note of the canvas version conversion saves."""
IMPORT_NODE_ID = "import_1"
"""Node id of the adopted Import block."""
PREDICT_NODE_ID = "predict_1"
"""Node id of the Predict block linked to the item graph."""
ITEMS_PORT = "items"
"""Port that carries items from Import to Predict."""
PREDICT_X = 320
"""Horizontal position of the Predict block on the canvas."""
PINNED_RUN_PARAMS = ("item_count", "scope")
"""Params of a past prediction copied into its adopted run summary."""
RESULT_COUNTS = ("items", "done", "failed")
"""Worker counts of a past prediction copied into its adopted run summary."""


@dataclass(frozen=True)
class ConversionResult:
    """What a conversion did.

    Attributes:
        converted: Whether this call saved canvas v1.
        version_number: The latest canvas version after the call; ``None`` when the project has none.
    """

    converted: bool
    version_number: int | None


@dataclass(frozen=True)
class ConversionPaths:
    """Folders conversion reads.

    Attributes:
        workspace: Workspace folder (artifact paths are relative to it).
        activities: Parent folder of the activity folders.
    """

    workspace: Path
    activities: Path


def latest_canvas_number(session: Session, project_id: str) -> int | None:
    """Give the number of a project's latest canvas version.

    Args:
        session: Open session.
        project_id: Project identifier.

    Returns:
        The highest version number, or ``None`` when no canvas is saved.
    """
    return session.scalar(
        select(PipelineVersion.number)
        .where(PipelineVersion.project_id == project_id)
        .order_by(PipelineVersion.number.desc())
        .limit(1)
    )


def project_tasks(session: Session, project_id: str) -> list[Task]:
    """List the tasks of a project, oldest first.

    Args:
        session: Open session.
        project_id: Project identifier.

    Returns:
        The task rows.
    """
    return list(
        session.scalars(select(Task).where(Task.project_id == project_id).order_by(Task.created_at, Task.id))
    )


def past_predictions(session: Session, project_id: str) -> list[ActivityRecord]:
    """List the done ``workflow.run`` activities of a project that no block run holds yet, oldest first.

    Args:
        session: Open session.
        project_id: Project identifier.

    Returns:
        The activity rows; an activity submitted for a block run (its params carry ``block_run_id``)
        is left out.
    """
    held = select(BlockRun.activity_id).where(
        BlockRun.project_id == project_id, BlockRun.activity_id.is_not(None)
    )
    rows = session.scalars(
        select(ActivityRecord)
        .where(
            ActivityRecord.project_id == project_id,
            ActivityRecord.kind == WORKFLOW_RUN_KIND,
            ActivityRecord.status == ActivityStatus.DONE.value,
            ActivityRecord.id.not_in(held),
        )
        .order_by(ActivityRecord.created_at, ActivityRecord.id)
    )
    return [row for row in rows if BLOCK_RUN_PARAM not in activity_params(row)]


def activity_params(record: ActivityRecord) -> dict[str, Any]:
    """Read the stored params of an activity row.

    Args:
        record: Row of ``activity_records``.

    Returns:
        Its params, empty when none are stored.
    """
    params = (record.payload or {}).get("params")
    return dict(params) if isinstance(params, Mapping) else {}


def activity_result(record: ActivityRecord) -> dict[str, Any]:
    """Read the stored result of an activity row.

    Args:
        record: Row of ``activity_records``.

    Returns:
        Its result, empty when none is stored.
    """
    result = (record.payload or {}).get("result")
    return dict(result) if isinstance(result, Mapping) else {}


def ran_graph_numbers(predictions: Iterable[ActivityRecord]) -> list[int]:
    """List the item graph versions past predictions ran, each once.

    Args:
        predictions: Done ``workflow.run`` activities.

    Returns:
        The ``workflow_version`` numbers, in first-seen order.
    """
    numbers = (activity_params(record).get("workflow_version") for record in predictions)
    return list(dict.fromkeys(n for n in numbers if isinstance(n, int) and not isinstance(n, bool)))


def pinned_models(session: Session, documents: Iterable[Mapping[str, Any] | None]) -> list[str]:
    """List the models some item graph documents pin that still exist in the workspace.

    Args:
        session: Open session.
        documents: Workflow documents; ``None`` entries are skipped.

    Returns:
        Model ids in document and node order, each once.
    """
    ids = [model_id for document in documents if document for model_id in model_nodes(document).values()]
    return [model_id for model_id in dict.fromkeys(ids) if session.get(ModelRecord, model_id) is not None]


def graph_documents(session: Session, project_id: str, numbers: Sequence[int]) -> list[dict[str, Any]]:
    """Read some item graph versions of a project.

    Args:
        session: Open session.
        project_id: Project identifier.
        numbers: Version numbers.

    Returns:
        Their documents, in version order; unknown numbers are skipped.
    """
    if not numbers:
        return []
    return list(
        session.scalars(
            select(WorkflowVersion.document)
            .where(WorkflowVersion.project_id == project_id, WorkflowVersion.number.in_(numbers))
            .order_by(WorkflowVersion.number)
        )
    )


def latest_graph_number(session: Session, project_id: str) -> int | None:
    """Give the number of a project's latest item graph version.

    Args:
        session: Open session.
        project_id: Project identifier.

    Returns:
        The highest version number, or ``None`` when no item graph is saved.
    """
    return session.scalar(
        select(WorkflowVersion.number)
        .where(WorkflowVersion.project_id == project_id)
        .order_by(WorkflowVersion.number.desc())
        .limit(1)
    )


def import_node_params() -> dict[str, Any]:
    """Give the parameters of the adopted Import block, every field written.

    Returns:
        The defaults of ``ImportParams`` with ``adopted`` set and no source.
    """
    return ImportParams(adopted=True).model_dump(mode="json")


def predict_node_params(graph_number: int | None, model_id: str | None) -> dict[str, Any]:
    """Give the parameters of the Predict block linked to the project's item graph.

    Args:
        graph_number: Latest item graph version, or ``None`` when the project has none.
        model_id: The first model that graph pins, if any.

    Returns:
        The parameters, every field written: the version graph, or the implicit graph without one.
    """
    graph = ImplicitGraph() if graph_number is None else VersionGraph(mode="version", number=graph_number)
    return PredictParams(model_id=model_id, graph=graph).model_dump(mode="json")


def canvas_node(node_id: str, block: str, params: dict[str, Any], x: int) -> dict[str, Any]:
    """Build one node of the canvas document.

    Args:
        node_id: Node id.
        block: Pinned block reference ``type@version``.
        params: Node parameters.
        x: Horizontal position.

    Returns:
        The node with no title (the canvas numbers it).
    """
    return {
        "id": node_id,
        "block": block,
        "title": None,
        "params": params,
        "ui": {"position": {"x": x, "y": 0}},
    }


def canvas_document(import_params: dict[str, Any], predict_params: dict[str, Any] | None) -> dict[str, Any]:
    """Build the canvas v1 document.

    Args:
        import_params: Parameters of the Import block.
        predict_params: Parameters of the Predict block, or ``None`` for an Import block alone.

    Returns:
        The document: Import, then Predict linked on ``items`` when given.
    """
    nodes = [
        canvas_node(IMPORT_NODE_ID, f"{IMPORT_MANIFEST.type}@{IMPORT_MANIFEST.version}", import_params, 0)
    ]
    edges: list[dict[str, Any]] = []
    if predict_params is not None:
        block = f"{PREDICT_MANIFEST.type}@{PREDICT_MANIFEST.version}"
        nodes.append(canvas_node(PREDICT_NODE_ID, block, predict_params, PREDICT_X))
        edges.append(
            {
                "id": "e1",
                "source": {"node": IMPORT_NODE_ID, "port": ITEMS_PORT},
                "target": {"node": PREDICT_NODE_ID, "port": ITEMS_PORT},
                "binding": None,
            }
        )
    return {"schema_version": PIPELINE_SCHEMA_VERSION, "nodes": nodes, "edges": edges}


def import_fingerprint(params: Mapping[str, Any]) -> tuple[str, dict[str, Any]]:
    """Compute the fingerprint v1 of the adopted Import block (13 §5.3).

    Args:
        params: The Import node's parameters, as saved in the canvas.

    Returns:
        The fingerprint and its parts, built by ``pipeline/staleness.py`` as staleness rebuilds them:
        no inputs, and an ``extra`` of no source with the node's target and sampling.
    """
    parts = fingerprint_parts(IMPORT_MANIFEST.type, IMPORT_MANIFEST.version, params, {}, import_extra(params))
    return fingerprint(parts), parts


def adopted_run(
    session: Session, project_id: str, block_id: str, block_type: str, params: Mapping[str, Any]
) -> BlockRun:
    """Build an adopted block run row of one canvas block (not added to the session).

    Args:
        session: Open session (draws a free run id).
        project_id: Project identifier.
        block_id: Canvas node id.
        block_type: Its block type (version 1).
        params: The node's parameters, hashed into ``params_hash``.

    Returns:
        The row, ``done`` and adopted, with no pipeline run, activity or fingerprint.
    """
    return BlockRun(
        id=unused_short_id(session, BlockRun),
        project_id=project_id,
        kind=BlockRunKind.BLOCK.value,
        block_id=block_id,
        block_type=block_type,
        block_version=1,
        state=BlockRunState.DONE.value,
        adopted=True,
        params_hash=hash_json(dict(params)),
        fingerprint_parts={},
        outputs={},
    )


def stamp(run: BlockRun, started: datetime, finished: datetime) -> None:
    """Date an adopted run by the work it stands for.

    Args:
        run: The row.
        started: When that work started (also the row's ``created_at``, so runs list in that order).
        finished: When it ended.
    """
    run.created_at = started
    run.started_at = started
    run.finished_at = finished


def adopt_tasks(
    session: Session, project_id: str, tasks: Sequence[Task], params: Mapping[str, Any]
) -> BlockRun:
    """Write the adopted Import run that holds every task of the project.

    Args:
        session: Write session.
        project_id: Project identifier.
        tasks: The project's tasks, oldest first (at least one).
        params: The Import node's parameters.

    Returns:
        The run, with ``outputs.task_ids`` and its fingerprint v1.
    """
    run = adopted_run(session, project_id, IMPORT_NODE_ID, IMPORT_MANIFEST.type, params)
    run.fingerprint, run.fingerprint_parts = import_fingerprint(params)
    run.outputs = {TASK_IDS_OUTPUT: [task.id for task in tasks]}
    stamp(run, tasks[0].created_at, max(task.created_at for task in tasks))
    session.add(run)
    session.flush()
    return run


def prediction_summary(record: ActivityRecord) -> dict[str, Any]:
    """Build the run summary of a past prediction from what its activity stored.

    Args:
        record: Done ``workflow.run`` activity.

    Returns:
        The item graph it ran (``{"mode": "version", "number", "hash"}``), its item count and scope, and
        the worker counts, when stored.
    """
    params = activity_params(record)
    result = activity_result(record)
    summary: dict[str, Any] = {key: params[key] for key in PINNED_RUN_PARAMS if key in params}
    if "workflow_version" in params:
        summary["graph"] = {
            "mode": "version",
            "number": params["workflow_version"],
            "hash": result.get("workflow_hash"),
        }
    summary.update({key: result[key] for key in RESULT_COUNTS if key in result})
    return summary


def adopt_predictions(
    session: Session,
    paths: ConversionPaths,
    upstream: BlockRun,
    predictions: Sequence[ActivityRecord],
    params: Mapping[str, Any],
) -> list[BlockRun]:
    """Write one adopted Predict run per past prediction, fed by the adopted Import run.

    Args:
        session: Write session.
        paths: Workspace and activity folders.
        upstream: The adopted Import run.
        predictions: Done ``workflow.run`` activities, oldest first.
        params: The Predict node's parameters.

    Returns:
        The runs: ``done`` with the results folder as output artifact, or ``output_removed`` when the
        folder is gone.
    """
    runs = []
    for record in predictions:
        run = adopted_run(session, upstream.project_id, PREDICT_NODE_ID, PREDICT_MANIFEST.type, params)
        run.activity_id = record.id
        run.outputs = {"activity_id": record.id, "summary": prediction_summary(record)}
        stamp(run, record.created_at, record.updated_at)
        results = paths.activities / record.id / RESULTS_DIR
        if not results.is_dir():
            run.state = BlockRunState.OUTPUT_REMOVED.value
        session.add(run)
        session.add(BlockRunInput(block_run_id=run.id, port=ITEMS_PORT, upstream_block_run_id=upstream.id))
        session.flush()
        if results.is_dir():
            record_artifact(
                session, paths.workspace, run.id, ArtifactRole.OUTPUT, ArtifactLocation.ACTIVITY, results
            )
            session.flush()
            refresh_sizes(session, paths.workspace, run)
        runs.append(run)
    return runs


def convert_project(
    session: Session, project_id: str, versions: PipelineVersionService, paths: ConversionPaths
) -> ConversionResult:
    """Convert a project made before the canvas into canvas v1 (13 §6); idempotent.

    Args:
        session: Write session; the caller commits, so everything is written or nothing is.
        project_id: Project identifier.
        versions: Canvas version service (validates the document against the registered blocks).
        paths: Workspace and activity folders.

    Returns:
        Whether canvas v1 was saved, and the latest canvas version number.

    Raises:
        ProjectError: ``project_not_found`` or ``project_archived``.
    """
    load_active_project(session, project_id)
    existing = latest_canvas_number(session, project_id)
    if existing is not None:
        return ConversionResult(False, existing)
    predictions = past_predictions(session, project_id)
    latest_graph = latest_document(session, WorkflowVersion, project_id)
    ran = graph_documents(session, project_id, ran_graph_numbers(predictions))
    for model_id in pinned_models(session, [latest_graph, *ran]):
        link_model(session, project_id, model_id)
    tasks = project_tasks(session, project_id)
    if not tasks:
        return ConversionResult(False, None)
    import_params = import_node_params()
    predict_params = None
    if latest_graph is not None or predictions:
        first_model = next(iter(pinned_models(session, [latest_graph])), None)
        predict_params = predict_node_params(latest_graph_number(session, project_id), first_model)
    version, _ = versions.save(
        session, project_id, canvas_document(import_params, predict_params), CONVERSION_NOTE, base_number=None
    )
    import_run = adopt_tasks(session, project_id, tasks, import_params)
    if predict_params is not None:
        adopt_predictions(session, paths, import_run, predictions, predict_params)
    return ConversionResult(True, version.number)
