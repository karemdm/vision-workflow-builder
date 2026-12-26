"""Read the results of a prediction (a ``workflow.run`` activity), also while it is still running.

The worker keeps, in the activity folder, ``input.json`` (the items in run order), one result file per
item and ``results/index.jsonl`` with one summary line per finished item (``workers/results_index.py``).
Lists, filters and counts read the index only; one item reads its own files. File names are built from
an item id that is a member of the run, never from text of the request.
"""

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal

from sqlalchemy import select
from sqlalchemy.orm import Session

from vision_workflow_builder.activities.kinds import WORKFLOW_RUN_KIND, WORKFLOW_TEST_KIND
from vision_workflow_builder.activities.runner import ActivityRunner
from vision_workflow_builder.activities.settings import INPUT_FILE_NAME
from vision_workflow_builder.core.errors import AppError
from vision_workflow_builder.storage.pagination import decode_cursor, encode_cursor
from vision_workflow_builder.storage.project_tables import Item
from vision_workflow_builder.tasks.errors import TaskError, TaskErrorCode
from vision_workflow_builder.tasks.workflow_runs import RESULTS_DIR, read_result_file
from vision_workflow_builder.workers.report_export import SUFFIXES
from vision_workflow_builder.workers.results_index import read_index

StatusFilter = Literal["done", "failed", "pending", "with_regions", "nothing_found"]
FileKind = Literal["overlay", "csv", "json"]
PENDING = "pending"
CURSOR_SORT = "position"
METADATA_CHUNK = 500
# A test on a sample (editor) stores its result the same way as a prediction.
RUN_KINDS = frozenset({WORKFLOW_RUN_KIND, WORKFLOW_TEST_KIND})


@dataclass(frozen=True)
class RunResults:
    """The stored results of one prediction.

    Attributes:
        activity_id: The activity id.
        results_dir: Folder with the result files and the index.
        item_ids: Items of the run, in run order.
        index: Summary entry of every finished item, by item id.
    """

    activity_id: str
    results_dir: Path
    item_ids: list[str]
    index: dict[str, dict[str, Any]]


def not_found(activity_id: str, item_id: str | None = None) -> TaskError:
    """Build the error for results that are not on disk.

    Args:
        activity_id: The activity id.
        item_id: The item, when the miss is about one item.

    Returns:
        The ``result_not_found`` error.
    """
    params = {"activity_id": activity_id, **({} if item_id is None else {"item_id": item_id})}
    return TaskError(TaskErrorCode.RESULT_NOT_FOUND, "the result is not on disk", params)


def open_run(runner: ActivityRunner, activities_dir: Path, activity_id: str) -> RunResults:
    """Open the stored results of a ``workflow.run`` activity.

    Args:
        runner: Activity runner.
        activities_dir: Parent folder of the activity folders.
        activity_id: The activity id.

    Returns:
        The items in run order and the index as it is now.

    Raises:
        ActivityError: ``activity_not_found`` when there is no such activity.
        AppError: ``activity_not_found`` when the activity is neither a prediction run nor a test on a
            sample.
        TaskError: ``result_not_found`` when the run's input file is gone or unreadable.
    """
    activity = runner.get(activity_id)
    if activity.kind not in RUN_KINDS:
        raise AppError("activity_not_found", {"activity_id": activity_id}, "the activity is not a prediction")
    folder = activities_dir / activity.id
    try:
        document = json.loads((folder / INPUT_FILE_NAME).read_text(encoding="utf-8"))
        item_ids = [str(entry["item_id"]) for entry in document["items"]]
    except (OSError, ValueError, KeyError, TypeError) as error:
        raise not_found(activity_id) from error
    results_dir = folder / RESULTS_DIR
    return RunResults(activity.id, results_dir, item_ids, read_index(results_dir))


def status_of(entry: dict[str, Any] | None) -> str:
    """Name the status of an item from its index entry.

    Args:
        entry: Index entry, ``None`` when the item has none.

    Returns:
        ``done``, ``failed`` or ``pending``.
    """
    return PENDING if entry is None else str(entry["status"])


def matches(entry: dict[str, Any] | None, status: StatusFilter | None, class_id: str | None) -> bool:
    """Tell whether an item passes the status and class filters.

    Args:
        entry: Index entry of the item, ``None`` when pending.
        status: ``done``, ``failed``, ``pending``, ``with_regions`` (done, at least one region) or
            ``nothing_found`` (done, no region); ``None`` for any.
        class_id: Keep items with at least one region of this class; ``None`` for any.

    Returns:
        ``True`` when the item is kept.
    """
    found = 0 if entry is None else int(entry["region_count"])
    wanted = {
        None: True,
        "done": status_of(entry) == "done",
        "failed": status_of(entry) == "failed",
        "pending": entry is None,
        "with_regions": status_of(entry) == "done" and found > 0,
        "nothing_found": status_of(entry) == "done" and found == 0,
    }
    if not wanted[status]:
        return False
    return class_id is None or (entry is not None and class_id in entry["class_counts"])


def item_metadata(session: Session, item_ids: list[str]) -> dict[str, dict[str, Any]]:
    """Read the name and video position of items from the database.

    Args:
        session: Read session.
        item_ids: Item ids.

    Returns:
        ``{source_name, kind, frame_index, timestamp_seconds}`` per item that still exists.
    """
    found: dict[str, dict[str, Any]] = {}
    for start in range(0, len(item_ids), METADATA_CHUNK):
        rows = session.scalars(select(Item).where(Item.id.in_(item_ids[start : start + METADATA_CHUNK])))
        for row in rows:
            found[row.id] = {
                "source_name": row.source_name,
                "kind": row.kind,
                "frame_index": row.frame_index,
                "timestamp_seconds": row.timestamp_seconds,
            }
    return found


def result_entry(
    item_id: str, entry: dict[str, Any] | None, metadata: dict[str, Any] | None
) -> dict[str, Any]:
    """Build one row of the results list.

    Args:
        item_id: Item id.
        entry: Index entry, ``None`` when the item has no result yet.
        metadata: The item's database fields, ``None`` when the item no longer exists.

    Returns:
        ``{item_id, source_name, kind, frame_index, timestamp_seconds, status, seconds, region_count,
        class_counts, error_code}``.
    """
    known = metadata or {"source_name": None, "kind": None, "frame_index": None, "timestamp_seconds": None}
    return {
        "item_id": item_id,
        **known,
        "status": status_of(entry),
        "seconds": None if entry is None else entry["seconds"],
        "region_count": 0 if entry is None else entry["region_count"],
        "class_counts": {} if entry is None else entry["class_counts"],
        "error_code": None if entry is None else entry["error_code"],
    }


def list_results(
    session: Session,
    run: RunResults,
    status: StatusFilter | None,
    class_id: str | None,
    limit: int,
    cursor: str | None,
) -> dict[str, Any]:
    """List one page of the items of a run, in run order, pending ones included.

    Args:
        session: Read session.
        run: The opened run.
        status: Status filter (see :func:`matches`).
        class_id: Class filter (see :func:`matches`).
        limit: Page size.
        cursor: Cursor of the previous page.

    Returns:
        ``{items, next_cursor, total, total_is_estimate}``; the total is exact.

    Raises:
        InvalidCursorError: When the cursor is malformed.
    """
    last = -1 if cursor is None else int(decode_cursor(cursor, CURSOR_SORT, "asc")[0])
    kept = [
        position
        for position, item_id in enumerate(run.item_ids)
        if matches(run.index.get(item_id), status, class_id)
    ]
    rest = [position for position in kept if position > last]
    page = rest[:limit]
    ids = [run.item_ids[position] for position in page]
    metadata = item_metadata(session, ids)
    next_cursor = None
    if len(rest) > limit:
        next_cursor = encode_cursor(CURSOR_SORT, "asc", page[-1], ids[-1])
    return {
        "items": [result_entry(item_id, run.index.get(item_id), metadata.get(item_id)) for item_id in ids],
        "next_cursor": next_cursor,
        "total": len(kept),
        "total_is_estimate": False,
    }


def require_member(run: RunResults, item_id: str) -> None:
    """Refuse an item that is not part of the run.

    Args:
        run: The opened run.
        item_id: Item id from the request.

    Raises:
        TaskError: ``result_not_found`` when the run has no such item.
    """
    if item_id not in set(run.item_ids):
        raise not_found(run.activity_id, item_id)


def read_item_result(run: RunResults, item_id: str) -> dict[str, Any]:
    """Read the result document and the report of one item.

    Args:
        run: The opened run.
        item_id: Item id from the request (checked against the run).

    Returns:
        ``{result, report, files}``: the result document without its raw ``outputs``, the report
        (regions with class names and RLE masks, skipped inputs and nodes; ``None`` without an Output
        block or after a failure) and the kinds of files on disk.

    Raises:
        TaskError: ``result_not_found`` when the item is not in the run or has no result file yet.
    """
    require_member(run, item_id)
    path = run.results_dir / f"{item_id}.json"
    if not path.is_file():
        raise not_found(run.activity_id, item_id)
    result = read_result_file(path)
    result.pop("outputs", None)
    report_file = run.results_dir / (item_id + SUFFIXES["json"])
    report = read_result_file(report_file) if report_file.is_file() else None
    files = [kind for kind, suffix in SUFFIXES.items() if (run.results_dir / (item_id + suffix)).is_file()]
    return {"result": result, "report": report, "files": files}


def item_detail(session: Session, run: RunResults, item_id: str) -> dict[str, Any]:
    """Read everything the viewer needs about one item.

    Args:
        session: Read session.
        run: The opened run.
        item_id: Item id from the request (checked against the run).

    Returns:
        ``{item, result, report, files}``: the list row of the item (see :func:`result_entry`) and
        the fields of :func:`read_item_result`.

    Raises:
        TaskError: ``result_not_found`` when the item is not in the run or has no result file yet.
    """
    files = read_item_result(run, item_id)
    row = result_entry(item_id, run.index.get(item_id), item_metadata(session, [item_id]).get(item_id))
    return {"item": row, **files}


def item_file_path(run: RunResults, item_id: str, kind: FileKind) -> Path:
    """Find one of the Output block files of an item.

    Args:
        run: The opened run.
        item_id: Item id from the request (checked against the run).
        kind: ``overlay``, ``csv`` or ``json``.

    Returns:
        The path of the file.

    Raises:
        TaskError: ``result_not_found`` when the item is not in the run or the file is not on disk.
    """
    require_member(run, item_id)
    path = run.results_dir / (item_id + SUFFIXES[kind])
    if not path.is_file():
        raise not_found(run.activity_id, item_id)
    return path


def is_unreadable(run: RunResults, item_id: str, entry: dict[str, Any]) -> bool:
    """Tell whether a finished item lost a file that its index entry relies on.

    Args:
        run: The opened run.
        item_id: Item id (a member of the run).
        entry: Its index entry.

    Returns:
        ``True`` when the result file is gone, or the report file is gone for an item with regions
        (a file deleted or cleaned while the run went on).
    """
    if not (run.results_dir / f"{item_id}.json").is_file():
        return True
    return bool(entry["region_count"]) and not (run.results_dir / (item_id + SUFFIXES["json"])).is_file()


def run_summary(run: RunResults) -> dict[str, Any]:
    """Count the items of a run per status and the regions per class.

    Args:
        run: The opened run.

    Returns:
        ``{total, done, failed, pending, with_regions, nothing_found, regions, unreadable, classes}``
        where ``unreadable`` counts finished items whose result or report file is missing (see
        :func:`is_unreadable`; the exports leave them out) and
        ``classes`` lists ``{class_id, regions, items}`` by regions, most first.
    """
    counts = {"done": 0, "failed": 0, "with_regions": 0, "nothing_found": 0, "regions": 0}
    per_class: dict[str, dict[str, int]] = {}
    unreadable = 0
    for item_id in (item_id for item_id in run.item_ids if item_id in run.index):
        entry = run.index[item_id]
        unreadable += is_unreadable(run, item_id, entry)
        counts[entry["status"]] += 1
        counts["regions"] += entry["region_count"]
        if entry["status"] == "done":
            counts["with_regions" if entry["region_count"] else "nothing_found"] += 1
        for class_id, found in entry["class_counts"].items():
            totals = per_class.setdefault(class_id, {"regions": 0, "items": 0})
            totals["regions"] += found
            totals["items"] += 1
    classes: list[dict[str, Any]] = [
        {"class_id": class_id, **totals} for class_id, totals in per_class.items()
    ]
    classes.sort(key=lambda row: (-row["regions"], row["class_id"]))
    total = len(run.item_ids)
    return {
        "total": total,
        **counts,
        "pending": total - counts["done"] - counts["failed"],
        "unreadable": unreadable,
        "classes": classes,
    }
