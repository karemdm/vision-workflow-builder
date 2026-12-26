"""Run a saved workflow over items: prepare the worker input, queue the activity, read the outcome.

``submit_workflow_run`` builds the input of the ``workflow.run`` worker (``workers/run_workflow.py``)
from a stored workflow version, the project's classes and the chosen items, then queues the activity on
the ``cpu`` queue with that input as a file in the activity folder (not in the database).
The worker writes one result file per item (result and trace) in the activity folder;
``finalise_workflow_run`` is the runner's finaliser: it reads those files and returns the counts to store.
There is no results table yet: the files in ``<activity folder>/results`` are the stored trace.
"""

import json
from collections.abc import Sequence
from pathlib import Path
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from vision_workflow_builder.activities.kinds import WORKFLOW_RUN_KIND
from vision_workflow_builder.activities.models import Activity, ActivityPriority
from vision_workflow_builder.activities.runner import ActivityRunner
from vision_workflow_builder.models.service import run_models
from vision_workflow_builder.projects.catalog import ClassCatalog as ProjectClassCatalog
from vision_workflow_builder.projects.workflow_versions import WorkflowVersionService
from vision_workflow_builder.storage.blobs import BlobStore
from vision_workflow_builder.storage.project_tables import Item, Task
from vision_workflow_builder.tasks.errors import TaskError, TaskErrorCode
from vision_workflow_builder.workers.report_export import SUFFIXES

RESULTS_DIR = "results"
MAX_ITEMS_PER_RUN = 10_000


def invalid(detail: str, field: str) -> TaskError:
    """Build a validation error.

    Args:
        detail: What is wrong.
        field: Offending field.

    Returns:
        The error, ready to raise.
    """
    return TaskError(TaskErrorCode.VALIDATION, detail, {"field": field})


def checked_item_ids(item_ids: Sequence[str]) -> list[str]:
    """Drop repeated item ids and check how many are left.

    Args:
        item_ids: Items to run, in order.

    Returns:
        The ids in order, each once.

    Raises:
        TaskError: With ``VALIDATION`` when no item is given or there are too many.
    """
    ordered = list(dict.fromkeys(item_ids))
    if not ordered or len(ordered) > MAX_ITEMS_PER_RUN:
        raise invalid(f"give between 1 and {MAX_ITEMS_PER_RUN} items", "item_ids")
    return ordered


def prepare_document_run(
    session: Session,
    blobs: BlobStore,
    project_id: str,
    document: dict[str, Any],
    digest: str,
    item_ids: Sequence[str],
    model_versions: dict[str, str] | None = None,
) -> dict[str, Any]:
    """Build the worker input for a canonical workflow document and checked item ids.

    Args:
        session: Read session.
        blobs: Blob store (gives the image path of each item).
        project_id: Project that owns the items.
        document: Canonical workflow document (a saved version, or a validated draft).
        digest: Its ``workflow_hash``.
        item_ids: Items to run, in order, each once (see :func:`checked_item_ids`).
        model_versions: Model version per model-slot node id for slots the registry does not resolve;
            the Detect nodes get the version of the model they name.

    Returns:
        ``{"workflow", "workflow_hash", "classes", "model_versions", "models", "items"}``.

    Raises:
        ModelError: ``model_not_found`` when a Detect node names an unknown model.
        TaskError: With ``VALIDATION`` when an item is not an item of the project.
    """
    classes = ProjectClassCatalog().list_classes(session, project_id)
    rows = session.scalars(
        select(Item)
        .join(Task, Task.id == Item.task_id)
        .where(Task.project_id == project_id, Item.id.in_(item_ids))
    ).all()
    by_id = {row.id: row for row in rows}
    missing = [item_id for item_id in item_ids if item_id not in by_id]
    if missing:
        raise invalid(f"{len(missing)} item(s) are not in the project, first: {missing[0]}", "item_ids")
    resolved, models = run_models(session, blobs, document)
    return {
        "workflow": document,
        "workflow_hash": digest,
        "classes": [{"id": entry.id, "name": entry.name} for entry in classes],
        "model_versions": {**(model_versions or {}), **resolved},
        "models": models,
        "items": [
            {
                "item_id": item_id,
                "content_hash": by_id[item_id].blob_hash,
                "path": str(blobs.path_for(by_id[item_id].blob_hash)),
            }
            for item_id in item_ids
        ],
    }


def prepare_run_params(
    session: Session,
    blobs: BlobStore,
    project_id: str,
    version_number: int,
    item_ids: Sequence[str],
    model_versions: dict[str, str] | None = None,
) -> dict[str, Any]:
    """Build the worker input for a workflow version and a list of items.

    Args:
        session: Read session.
        blobs: Blob store (gives the image path of each item).
        project_id: Project that owns the workflow and the items.
        version_number: Number of the saved workflow version.
        item_ids: Items to run, in order (repeated ids count once).
        model_versions: Model version per model-slot node id for slots the registry does not resolve;
            the Detect nodes get the version of the model they name.

    Returns:
        ``{"workflow", "workflow_hash", "classes", "model_versions", "models", "items"}``.

    Raises:
        ModelError: ``model_not_found`` when a Detect node names an unknown model.
        ProjectError: When the project or the workflow version does not exist.
        TaskError: With ``VALIDATION`` when no item is given, there are too many, or one is not an item
            of the project.
    """
    ordered = checked_item_ids(item_ids)
    version = WorkflowVersionService().get(session, project_id, version_number)
    return prepare_document_run(
        session, blobs, project_id, version.document or {}, version.content_hash, ordered, model_versions
    )


def submit_workflow_run(
    runner: ActivityRunner,
    session: Session,
    blobs: BlobStore,
    project_id: str,
    version_number: int,
    item_ids: Sequence[str],
    priority: ActivityPriority = ActivityPriority.NORMAL,
    summary_extra: dict[str, Any] | None = None,
) -> Activity:
    """Prepare the input and queue a ``workflow.run`` activity.

    Args:
        runner: Activity runner of the server.
        session: Read session.
        blobs: Blob store.
        project_id: Project that owns the workflow and the items.
        version_number: Number of the saved workflow version.
        item_ids: Items to run.
        priority: Scheduling priority.
        summary_extra: More entries for the stored params (for example the scope of a prediction).

    Returns:
        The waiting activity (queue ``cpu``). Its stored params are only the version and item count
        (plus ``summary_extra``):
        the worker input (document, items) goes to ``input.json`` in its folder. When it is done the
        folder holds the results.

    Raises:
        ModelError: ``model_not_found`` when a Detect node names an unknown model.
        ProjectError: When the project or the workflow version does not exist.
        TaskError: With ``VALIDATION`` for a bad item list.
    """
    run_input = prepare_run_params(session, blobs, project_id, version_number, item_ids)
    summary = {
        **(summary_extra or {}),
        "workflow_version": version_number,
        "item_count": len(run_input["items"]),
    }
    return runner.submit(
        WORKFLOW_RUN_KIND, summary, project_id=project_id, priority=priority, large_input=run_input
    )


def read_result_file(path: Path) -> dict[str, Any]:
    """Read one per-item result file.

    Args:
        path: File written by the worker.

    Returns:
        The decoded document.

    Raises:
        TaskError: With ``VALIDATION`` when it cannot be read.
    """
    try:
        document = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as error:
        raise invalid(f"cannot read the result {path.name}: {error}", "results") from error
    if not isinstance(document, dict):
        raise invalid(f"the result {path.name} is not an object", "results")
    return document


def finalise_workflow_run(activities_dir: Path, activity: Activity, result: dict[str, Any]) -> dict[str, Any]:
    """Read the result files of a done ``workflow.run`` activity and build the result to store.

    This is the runner's finaliser of the kind (bind the first argument with ``functools.partial``).

    Args:
        activities_dir: Parent folder of the activity folders.
        activity: The activity whose worker said ``done``.
        result: Result the worker sent (counts and the workflow hash).

    Returns:
        The worker counts plus ``failed_items`` (up to 20 ``{item_id, code}``), ``skipped_nodes``
        (node runs skipped by a gate) and ``results`` (the folder name, relative to the activity folder).

    Raises:
        TaskError: With ``VALIDATION`` when a result file is unreadable or the files do not match the counts.
    """
    folder = activities_dir / activity.id / RESULTS_DIR
    failed: list[dict[str, str]] = []
    skipped_nodes = 0
    # The Output block writes `<item_id>.report.json` next to each result file; only the result files count.
    files = sorted(path for path in folder.glob("*.json") if not path.name.endswith(SUFFIXES["json"]))
    for path in files:
        document = read_result_file(path)
        if document.get("status") != "done":
            error = document.get("error") or {}
            failed.append({"item_id": str(document.get("item_id")), "code": str(error.get("code"))})
        skipped_nodes += sum(1 for entry in document.get("trace", []) if entry.get("status") == "skipped")
    if len(files) != result.get("items"):
        raise invalid(f"expected {result.get('items')} result files, found {len(files)}", "results")
    return {**result, "failed_items": failed[:20], "skipped_nodes": skipped_nodes, "results": RESULTS_DIR}
