"""Tests for vision_workflow_builder.workers.results_index."""

import json
import os
from pathlib import Path
from typing import Any

import pytest

from vision_workflow_builder.workers import file_retry
from vision_workflow_builder.workers.results_index import (
    INDEX_NAME,
    append_entry,
    compact_index,
    entry_from_files,
    index_path,
    read_index,
)


def entry(item_id: str, status: str = "done", regions: int = 0) -> dict[str, Any]:
    """Build an index entry.

    Args:
        item_id: Item id.
        status: ``done`` or ``failed``.
        regions: Region count.

    Returns:
        The entry.
    """
    counts = {"car": regions} if regions else {}
    return {
        "item_id": item_id,
        "status": status,
        "seconds": 0.5,
        "region_count": regions,
        "class_counts": counts,
        "error_code": None,
    }


def test_the_index_lives_next_to_the_item_results(tmp_path: Path) -> None:
    """The index file is ``results/index.jsonl``."""
    assert index_path(tmp_path) == tmp_path / INDEX_NAME


def test_entries_are_appended_one_line_each_and_the_last_line_of_an_item_wins(tmp_path: Path) -> None:
    """Appending creates the folder; a repeated item reads as its last line, in first-seen order."""
    results = tmp_path / "results"
    for line in (entry("a"), entry("b", regions=2), entry("a", "failed")):
        append_entry(results, line)
    assert len(index_path(results).read_text(encoding="utf-8").splitlines()) == 3
    assert read_index(results) == {"a": entry("a", "failed"), "b": entry("b", regions=2)}


def test_a_missing_index_is_empty_and_a_partial_or_foreign_line_is_skipped(tmp_path: Path) -> None:
    """A reader that meets a half-written last line or a stray line ignores it."""
    assert read_index(tmp_path) == {}
    good = json.dumps(entry("a"))
    index_path(tmp_path).write_text(f'{good}\n[1]\n{{"item_id": 3}}\nnot json\n{good[:20]}', encoding="utf-8")
    assert read_index(tmp_path) == {"a": entry("a")}


def write_files(folder: Path, item_id: str, regions: list[dict[str, Any]]) -> dict[str, Any]:
    """Write a report file for an item and build its result document.

    Args:
        folder: Results folder.
        item_id: Item id.
        regions: Regions of the report.

    Returns:
        The result document.
    """
    (folder / f"{item_id}.report.json").write_text(json.dumps({"regions": regions}), encoding="utf-8")
    return {"item_id": item_id, "status": "done", "seconds": 1.25, "files": {"json": "x"}, "error": None}


def test_the_entry_counts_regions_per_class_from_the_report(tmp_path: Path) -> None:
    """Region counts come from the report file next to the result."""
    document = write_files(tmp_path, "a", [{"class_id": "car"}, {"class_id": "bus"}, {"class_id": "car"}])
    assert entry_from_files(tmp_path, document) == {
        "item_id": "a",
        "status": "done",
        "seconds": 1.25,
        "region_count": 3,
        "class_counts": {"car": 2, "bus": 1},
        "error_code": None,
    }


@pytest.mark.parametrize("damage", ["no_files", "missing", "broken", "not_object"])
def test_the_entry_has_no_regions_without_a_usable_report(tmp_path: Path, damage: str) -> None:
    """No Output block, a missing report or an unreadable one all count as zero regions."""
    document = write_files(tmp_path, "a", [{"class_id": "car"}])
    path = tmp_path / "a.report.json"
    if damage == "no_files":
        document["files"] = {}
    elif damage == "missing":
        path.unlink()
    else:
        path.write_text("{" if damage == "broken" else "[]", encoding="utf-8")
    document["error"] = {"code": "boom"}
    result = entry_from_files(tmp_path, document)
    assert (result["region_count"], result["class_counts"], result["error_code"]) == (0, {}, "boom")


def test_compaction_keeps_one_line_per_kept_item_in_run_order_and_backfills_missing_ones(
    tmp_path: Path,
) -> None:
    """Dropped items lose their lines, repeats collapse, a kept item without a line is rebuilt."""
    for line in (entry("c", regions=1), entry("a"), entry("b", "failed"), entry("a", regions=4), entry("z")):
        append_entry(tmp_path, line)
    compact_index(
        tmp_path,
        ["a", "b", "c", "d"],
        lambda item_id: item_id != "b",
        lambda item_id: entry(item_id, regions=9),
    )
    assert [json.loads(line) for line in index_path(tmp_path).read_text(encoding="utf-8").splitlines()] == [
        entry("a", regions=4),
        entry("c", regions=1),
        entry("d", regions=9),
    ]


def test_compaction_without_kept_items_leaves_an_empty_index(tmp_path: Path) -> None:
    """A run that starts from nothing gets an empty index file."""
    compact_index(tmp_path, ["a"], lambda item_id: False, lambda item_id: entry(item_id))
    assert index_path(tmp_path).read_text(encoding="utf-8") == ""


def test_compaction_does_not_create_the_results_folder_of_a_first_run(tmp_path: Path) -> None:
    """Nothing is written before the first item has a result."""
    compact_index(tmp_path / "results", ["a"], lambda item_id: True, lambda item_id: entry(item_id))
    assert not (tmp_path / "results").exists()


def test_compaction_and_reads_survive_a_reader_holding_the_index(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """On Windows a held-open index makes the replace fail a few times; the rewrite still lands."""
    append_entry(tmp_path, entry("a", regions=2))
    real = os.replace
    failures = [2]

    def flaky(source: str | Path, target: str | Path) -> None:
        if failures[0]:
            failures[0] -= 1
            raise PermissionError("held open")
        real(source, target)

    monkeypatch.setattr(file_retry.os, "replace", flaky)
    monkeypatch.setattr(file_retry, "RETRY_FIRST_DELAY", 0.0001)
    monkeypatch.setattr(file_retry.time, "sleep", lambda seconds: None)
    compact_index(tmp_path, ["a"], lambda item_id: True, lambda item_id: entry(item_id))
    assert failures[0] == 0 and read_index(tmp_path) == {"a": entry("a", regions=2)}
