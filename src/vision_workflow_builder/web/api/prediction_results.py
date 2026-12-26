"""Prediction results endpoints: list, one item, its files, the summary and the whole-run exports.

They read the files of a ``workflow.run`` activity, so they work while the run goes on (items without
a result are ``pending``). Handlers are plain functions so FastAPI runs them in worker threads. Errors
become the ``{code, detail, params}`` envelope: ``activity_not_found`` (also for an activity that is
not a prediction) and ``result_not_found`` (item not in the run, or its file is not on disk).
"""

from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from fastapi.responses import FileResponse, StreamingResponse

from vision_workflow_builder.activities.runner import ActivityRunner
from vision_workflow_builder.storage.pagination import DEFAULT_LIMIT, MAX_LIMIT
from vision_workflow_builder.tasks.prediction_export import csv_chunks, finished_rows, jsonl_chunks
from vision_workflow_builder.tasks.prediction_results import (
    FileKind,
    RunResults,
    StatusFilter,
    item_detail,
    item_file_path,
    list_results,
    open_run,
    run_summary,
)
from vision_workflow_builder.web.database import WorkspaceDatabase
from vision_workflow_builder.web.dependencies import get_activities_dir, get_activity_runner, get_database
from vision_workflow_builder.web.prediction_result_schemas import ResultDetail, ResultPage, RunSummary

router = APIRouter(prefix="/api/v1/predictions/{activity_id}", tags=["predictions"])
Database = Annotated[WorkspaceDatabase, Depends(get_database)]
Runner = Annotated[ActivityRunner, Depends(get_activity_runner)]
ActivitiesDir = Annotated[Path, Depends(get_activities_dir)]
FILE_ROUTES: dict[str, tuple[str, str]] = {
    "overlay": ("overlay.png", "image/png"),
    "csv": ("report.csv", "text/csv; charset=utf-8"),
    "json": ("report.json", "application/json"),
}


def file_urls(run: RunResults, item_id: str, kinds: list[str]) -> dict[str, str]:
    """Build the URLs of the files of an item.

    Args:
        run: The opened run.
        item_id: Item id.
        kinds: Kinds of files that exist.

    Returns:
        URL by kind.
    """
    base = f"/api/v1/predictions/{run.activity_id}/results/{item_id}"
    return {kind: f"{base}/{FILE_ROUTES[kind][0]}" for kind in kinds}


@router.get("/results")
def get_results(
    activity_id: str,
    database: Database,
    runner: Runner,
    activities_dir: ActivitiesDir,
    status: StatusFilter | None = None,
    class_id: str | None = None,
    limit: Annotated[int, Query(ge=1, le=MAX_LIMIT)] = DEFAULT_LIMIT,
    cursor: str | None = None,
) -> ResultPage:
    """List the items of a prediction in run order, pending ones included.

    Args:
        activity_id: The prediction (activity id).
        database: Workspace database.
        runner: Activity runner.
        activities_dir: Parent folder of the activity folders.
        status: ``done``, ``failed``, ``pending``, ``with_regions`` or ``nothing_found``.
        class_id: Only items with at least one region of this class.
        limit: Page size.
        cursor: Cursor from the previous page.

    Returns:
        The page.
    """
    run = open_run(runner, activities_dir, activity_id)
    page = database.read(lambda session: list_results(session, run, status, class_id, limit, cursor))
    return ResultPage.model_validate(page)


@router.get("/summary")
def get_summary(activity_id: str, runner: Runner, activities_dir: ActivitiesDir) -> RunSummary:
    """Count a prediction's items per status and its regions per class.

    Args:
        activity_id: The prediction (activity id).
        runner: Activity runner.
        activities_dir: Parent folder of the activity folders.

    Returns:
        The counts.
    """
    return RunSummary.model_validate(run_summary(open_run(runner, activities_dir, activity_id)))


@router.get("/results/{item_id}")
def get_item_result(
    activity_id: str, item_id: str, database: Database, runner: Runner, activities_dir: ActivitiesDir
) -> ResultDetail:
    """Read one item's result: regions, labels, trace, errors and links to its files.

    Args:
        activity_id: The prediction (activity id).
        item_id: Item id.
        database: Workspace database.
        runner: Activity runner.
        activities_dir: Parent folder of the activity folders.

    Returns:
        The result document and the report.
    """
    run = open_run(runner, activities_dir, activity_id)
    detail = database.read(lambda session: item_detail(session, run, item_id))
    return ResultDetail.model_validate({**detail, "files": file_urls(run, item_id, detail["files"])})


def send_item_file(
    activity_id: str, item_id: str, kind: FileKind, runner: ActivityRunner, activities_dir: Path
) -> FileResponse:
    """Serve one Output block file of an item.

    Args:
        activity_id: The prediction (activity id).
        item_id: Item id.
        kind: ``overlay``, ``csv`` or ``json``.
        runner: Activity runner.
        activities_dir: Parent folder of the activity folders.

    Returns:
        The file.
    """
    run = open_run(runner, activities_dir, activity_id)
    name, media_type = FILE_ROUTES[kind]
    return FileResponse(
        item_file_path(run, item_id, kind), media_type=media_type, filename=f"{item_id}.{name}"
    )


@router.get("/results/{item_id}/overlay.png")
def get_item_overlay(
    activity_id: str, item_id: str, runner: Runner, activities_dir: ActivitiesDir
) -> FileResponse:
    """Download the full image with the regions drawn on it.

    Args:
        activity_id: The prediction (activity id).
        item_id: Item id.
        runner: Activity runner.
        activities_dir: Parent folder of the activity folders.

    Returns:
        The PNG.
    """
    return send_item_file(activity_id, item_id, "overlay", runner, activities_dir)


@router.get("/results/{item_id}/report.csv")
def get_item_csv(
    activity_id: str, item_id: str, runner: Runner, activities_dir: ActivitiesDir
) -> FileResponse:
    """Download the regions of the item as CSV.

    Args:
        activity_id: The prediction (activity id).
        item_id: Item id.
        runner: Activity runner.
        activities_dir: Parent folder of the activity folders.

    Returns:
        The CSV.
    """
    return send_item_file(activity_id, item_id, "csv", runner, activities_dir)


@router.get("/results/{item_id}/report.json")
def get_item_json(
    activity_id: str, item_id: str, runner: Runner, activities_dir: ActivitiesDir
) -> FileResponse:
    """Download the report of the item as JSON.

    Args:
        activity_id: The prediction (activity id).
        item_id: Item id.
        runner: Activity runner.
        activities_dir: Parent folder of the activity folders.

    Returns:
        The JSON.
    """
    return send_item_file(activity_id, item_id, "json", runner, activities_dir)


@router.get("/export.csv")
def export_csv(
    activity_id: str, database: Database, runner: Runner, activities_dir: ActivitiesDir
) -> StreamingResponse:
    """Stream the regions of every item done so far as one CSV (formula-safe, UTF-8 with a BOM).

    Args:
        activity_id: The prediction (activity id).
        database: Workspace database.
        runner: Activity runner.
        activities_dir: Parent folder of the activity folders.

    Returns:
        The CSV download.
    """
    run = open_run(runner, activities_dir, activity_id)
    rows = database.read(lambda session: finished_rows(session, run))
    headers = {"Content-Disposition": f'attachment; filename="predictions-{run.activity_id}.csv"'}
    return StreamingResponse(csv_chunks(run, rows), media_type="text/csv; charset=utf-8", headers=headers)


@router.get("/export.jsonl")
def export_jsonl(
    activity_id: str, database: Database, runner: Runner, activities_dir: ActivitiesDir
) -> StreamingResponse:
    """Stream one JSON line per item done so far: status, trace, regions.

    Args:
        activity_id: The prediction (activity id).
        database: Workspace database.
        runner: Activity runner.
        activities_dir: Parent folder of the activity folders.

    Returns:
        The JSON Lines download.
    """
    run = open_run(runner, activities_dir, activity_id)
    rows = database.read(lambda session: finished_rows(session, run))
    headers = {"Content-Disposition": f'attachment; filename="predictions-{run.activity_id}.jsonl"'}
    return StreamingResponse(jsonl_chunks(run, rows), media_type="application/x-ndjson", headers=headers)
