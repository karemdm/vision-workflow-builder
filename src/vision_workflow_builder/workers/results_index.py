"""One summary line per finished item of a ``workflow.run`` activity, in ``results/index.jsonl``.

The server lists, filters and counts the results of a run from this file, so it never opens thousands
of report files for one page. Each line is a JSON object::

    {"item_id", "status": "done" | "failed", "seconds", "region_count", "class_counts": {class_id: n},
     "error_code": null | "<code>"}

Lines are appended with one ``write`` call on a file opened in append mode (a reader sees whole lines
or, at worst, a partial last line, which it skips). A run that starts again in the same folder first
rewrites the file atomically with one line per finished item (see :func:`compact_index`), so a retried
item never leaves two lines. The server also reads the file while the run goes on: when a line
repeats, the last one wins.
"""

import json
from collections.abc import Callable, Iterable, Mapping
from pathlib import Path
from typing import Any

from vision_workflow_builder.workers.file_retry import read_text_with_retry
from vision_workflow_builder.workers.report_export import SUFFIXES, write_atomic

INDEX_NAME = "index.jsonl"


def index_path(results_dir: Path) -> Path:
    """Return the index file of a results folder.

    Args:
        results_dir: Folder of the item results (``<activity>/results``).

    Returns:
        ``<results_dir>/index.jsonl``.
    """
    return results_dir / INDEX_NAME


def entry_from_files(results_dir: Path, document: Mapping[str, Any]) -> dict[str, Any]:
    """Build the index entry of one item from its result document and its report file.

    Args:
        results_dir: Folder of the item results.
        document: Result document of the item.

    Returns:
        The entry; the region counts come from ``<item_id>.report.json`` and are zero when the file
        is missing or unreadable (no Output block, or a failed item).
    """
    item_id = str(document["item_id"])
    classes: dict[str, int] = {}
    regions: list[Any] = []
    if document.get("files"):
        try:
            report = json.loads((results_dir / (item_id + SUFFIXES["json"])).read_text(encoding="utf-8"))
            regions = list(report.get("regions", []))
        except (OSError, ValueError, AttributeError):
            regions = []
    for region in regions:
        class_id = str(region["class_id"])
        classes[class_id] = classes.get(class_id, 0) + 1
    error = document.get("error") or {}
    return {
        "item_id": item_id,
        "status": document["status"],
        "seconds": document.get("seconds", 0.0),
        "region_count": len(regions),
        "class_counts": classes,
        "error_code": error.get("code"),
    }


def append_entry(results_dir: Path, entry: Mapping[str, Any]) -> None:
    """Append one entry to the index with a single write.

    Args:
        results_dir: Folder of the item results (created when missing).
        entry: The entry (see :func:`entry_from_files`).
    """
    results_dir.mkdir(parents=True, exist_ok=True)
    line = (json.dumps(dict(entry), separators=(",", ":")) + "\n").encode("utf-8")
    with index_path(results_dir).open("ab", buffering=0) as handle:
        handle.write(line)


def read_index(results_dir: Path) -> dict[str, dict[str, Any]]:
    """Read the index, the last line of an item winning.

    Args:
        results_dir: Folder of the item results.

    Returns:
        The entries by item id in order of first appearance; empty when there is no index. Lines
        that are not complete JSON objects with an ``item_id`` (a partial last line) are skipped.
    """
    entries: dict[str, dict[str, Any]] = {}
    try:
        text = read_text_with_retry(index_path(results_dir))
    except OSError:
        return entries
    for line in text.splitlines():
        try:
            entry = json.loads(line)
        except ValueError:
            continue
        if isinstance(entry, dict) and isinstance(entry.get("item_id"), str):
            entries[entry["item_id"]] = entry
    return entries


def compact_index(
    results_dir: Path,
    item_ids: Iterable[str],
    is_kept: Callable[[str], bool],
    backfill: Callable[[str], dict[str, Any]],
) -> None:
    """Rewrite the index with one line per kept item, in run order.

    A run that starts again calls this before it runs anything: the lines of items it will run again
    (failed ones, or results of another workflow) are dropped and an item that is kept but has no line
    (the worker stopped between its result file and its line) gets one.

    Args:
        results_dir: Folder of the item results.
        item_ids: Items of the run, in order.
        is_kept: Tells whether an item already has a finished result to keep.
        backfill: Builds the entry of a kept item that has no line.

    A results folder that does not exist yet (a first run) is left alone.
    """
    if not results_dir.is_dir():
        return
    known = read_index(results_dir)
    lines = []
    for item_id in item_ids:
        if is_kept(item_id):
            entry = known.get(item_id) or backfill(item_id)
            lines.append(json.dumps(dict(entry), separators=(",", ":")) + "\n")
    write_atomic(index_path(results_dir), "".join(lines).encode("utf-8"))
