"""Stream the results of a whole prediction as CSV or JSON Lines, items done so far, in run order.

The snapshot of finished items is taken once (from the index, plus their names from the database); the
files of each item are read while the response streams, so a run of 10,000 images is never held in
memory. The CSV reuses the cells of ``workers/report_export.py`` (``csv_rows``, ``safe_cell``), so a
spreadsheet never runs a region or a file name as a formula.
"""

import csv
import io
import json
from collections.abc import Iterator
from typing import Any

from sqlalchemy.orm import Session

from vision_workflow_builder.tasks.prediction_results import RunResults, item_metadata, result_entry
from vision_workflow_builder.workers.report_export import CSV_COLUMNS, SUFFIXES, csv_rows, safe_cell

BOM = b"\xef\xbb\xbf"
CSV_PREFIX = ("item_id", "source_name", "frame_index", "timestamp_seconds")


def finished_rows(session: Session, run: RunResults) -> list[dict[str, Any]]:
    """List the finished items of a run, in run order, with their names.

    Args:
        session: Read session.
        run: The opened run.

    Returns:
        The rows of the results list (see ``result_entry``) of every item that is done or failed.
    """
    ids = [item_id for item_id in run.item_ids if item_id in run.index]
    metadata = item_metadata(session, ids)
    return [result_entry(item_id, run.index[item_id], metadata.get(item_id)) for item_id in ids]


def read_json(run: RunResults, name: str) -> dict[str, Any] | None:
    """Read a JSON object of the results folder.

    Args:
        run: The opened run.
        name: File name inside the results folder (built by the caller from a member item id).

    Returns:
        The object, or ``None`` when the file is missing or unreadable.
    """
    try:
        document = json.loads((run.results_dir / name).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return document if isinstance(document, dict) else None


def csv_chunks(run: RunResults, rows: list[dict[str, Any]]) -> Iterator[bytes]:
    """Stream the regions of the finished items as CSV (UTF-8 with a BOM, LF line ends).

    Args:
        run: The opened run.
        rows: Finished items (see :func:`finished_rows`).

    Yields:
        The header first, then the lines of each item that has regions.
    """
    out = io.StringIO()
    writer = csv.writer(out, lineterminator="\n")
    writer.writerow((*CSV_PREFIX, *CSV_COLUMNS))
    yield BOM + out.getvalue().encode("utf-8")
    for row in rows:
        report = read_json(run, row["item_id"] + SUFFIXES["json"]) if row["region_count"] else None
        if report is None:
            continue
        out.seek(0)
        out.truncate()
        prefix = [
            safe_cell(row["item_id"]),
            safe_cell(row["source_name"] or ""),
            "" if row["frame_index"] is None else row["frame_index"],
            "" if row["timestamp_seconds"] is None else row["timestamp_seconds"],
        ]
        writer.writerows([*prefix, *cells] for cells in csv_rows(report["regions"]))
        yield out.getvalue().encode("utf-8")


def jsonl_chunks(run: RunResults, rows: list[dict[str, Any]]) -> Iterator[bytes]:
    """Stream one JSON line per finished item: status, trace, regions (masks as RLE).

    Args:
        run: The opened run.
        rows: Finished items (see :func:`finished_rows`).

    Yields:
        One UTF-8 line per item whose result file can be read.
    """
    for row in rows:
        result = read_json(run, row["item_id"] + ".json")
        if result is None:
            continue
        report = read_json(run, row["item_id"] + SUFFIXES["json"]) or {}
        line = {
            **{
                key: row[key]
                for key in ("item_id", "source_name", "kind", "frame_index", "timestamp_seconds")
            },
            "status": row["status"],
            "seconds": row["seconds"],
            "error": result.get("error"),
            "trace": result.get("trace", []),
            "regions": report.get("regions", []),
            "skipped_inputs": report.get("skipped_inputs", []),
            "skipped_nodes": report.get("skipped_nodes", []),
        }
        yield (json.dumps(line, ensure_ascii=False) + "\n").encode("utf-8")
