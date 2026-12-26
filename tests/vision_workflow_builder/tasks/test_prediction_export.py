"""Tests for vision_workflow_builder.tasks.prediction_export."""

import csv
import io
import json
from pathlib import Path

import pytest
from sqlalchemy.orm import Session

from vision_workflow_builder.tasks.prediction_export import (
    BOM,
    CSV_PREFIX,
    csv_chunks,
    finished_rows,
    jsonl_chunks,
    read_json,
)
from vision_workflow_builder.tasks.prediction_results import RunResults
from vision_workflow_builder.workers.report_export import CSV_COLUMNS, report_csv

from .conftest import region, write_run


def parsed(chunks: list[bytes]) -> list[list[str]]:
    """Decode CSV chunks into rows.

    Args:
        chunks: What ``csv_chunks`` yielded.

    Returns:
        The rows, header first.
    """
    return list(csv.reader(io.StringIO(b"".join(chunks).decode("utf-8-sig"), newline="")))


def test_finished_rows_are_the_done_and_failed_items_in_run_order(
    session: Session, run: RunResults, task_item_ids: list[str]
) -> None:
    """Pending items are left out."""
    rows = finished_rows(session, run)
    assert [row["item_id"] for row in rows] == task_item_ids[:4]


def test_csv_has_a_bom_the_header_and_the_regions_of_each_item(
    session: Session, run: RunResults, task_item_ids: list[str]
) -> None:
    """Item columns come first; items without regions or failed ones add no line."""
    chunks = list(csv_chunks(run, finished_rows(session, run)))
    assert chunks[0].startswith(BOM)
    table = parsed(chunks)
    assert table[0] == [*CSV_PREFIX, *CSV_COLUMNS]
    assert [(row[0], row[1], row[9]) for row in table[1:]] == [
        (task_item_ids[0], "img0.png", "CAR"),
        (task_item_ids[0], "img0.png", "CAR"),
        (task_item_ids[0], "img0.png", "BUS"),
        (task_item_ids[3], "img3.png", "BUS"),
    ]
    assert table[1][2:4] == ["", ""]


def test_csv_item_cells_equal_the_item_report_csv(
    session: Session, run: RunResults, task_item_ids: list[str]
) -> None:
    """The region cells are those ``report_csv`` writes for the same regions."""
    report = json.loads((run.results_dir / f"{task_item_ids[0]}.report.json").read_text(encoding="utf-8"))
    expected = list(csv.reader(io.StringIO(report_csv(report["regions"]))))[1:]
    table = parsed(list(csv_chunks(run, finished_rows(session, run))))
    assert [row[4:] for row in table[1:4]] == expected


def test_csv_never_leaves_a_formula_in_a_text_cell(task_item_ids: list[str], tmp_path: Path) -> None:
    """A class name or a file name that starts like a formula gets a leading quote."""
    write_run(tmp_path, task_item_ids[:1], {task_item_ids[0]: [region("car", class_name="=HYPERLINK(1)")]})
    opened = RunResults("run1", tmp_path / "run1" / "results", task_item_ids[:1], {})
    row = {
        "item_id": task_item_ids[0],
        "source_name": "=evil.png",
        "kind": "image",
        "frame_index": 3,
        "timestamp_seconds": 1.5,
        "region_count": 1,
    }
    table = parsed(list(csv_chunks(opened, [row])))
    assert table[1][1] == "'=evil.png" and table[1][2:4] == ["3", "1.5"] and table[1][9] == "'=HYPERLINK(1)"


def test_a_missing_report_is_skipped_in_both_formats(
    session: Session, run: RunResults, task_item_ids: list[str]
) -> None:
    """Cleaned files lose their item from the export; they do not stop it."""
    (run.results_dir / f"{task_item_ids[3]}.report.json").unlink()
    (run.results_dir / f"{task_item_ids[0]}.json").unlink()
    rows = finished_rows(session, run)
    assert {row[0] for row in parsed(list(csv_chunks(run, rows)))[1:]} == {task_item_ids[0]}
    assert [json.loads(line)["item_id"] for line in jsonl_chunks(run, rows)] == [
        task_item_ids[1],
        task_item_ids[2],
        task_item_ids[3],
    ]


def test_jsonl_has_one_line_per_finished_item_with_status_trace_and_regions(
    session: Session, run: RunResults, task_item_ids: list[str]
) -> None:
    """Done, empty and failed items each give a line; regions are the report's."""
    lines = [json.loads(chunk) for chunk in jsonl_chunks(run, finished_rows(session, run))]
    assert [(line["item_id"], line["status"], len(line["regions"])) for line in lines] == [
        (task_item_ids[0], "done", 3),
        (task_item_ids[1], "done", 0),
        (task_item_ids[2], "failed", 0),
        (task_item_ids[3], "done", 1),
    ]
    assert lines[0]["source_name"] == "img0.png" and lines[0]["trace"][0]["node"] == "in"
    assert lines[2]["error"]["code"] == "unreadable_image" and lines[0]["error"] is None


@pytest.mark.parametrize("content", ["{", "[]"])
def test_read_json_returns_none_for_unusable_files(run: RunResults, content: str) -> None:
    """A broken, non-object or missing file is ``None``."""
    (run.results_dir / "x.json").write_text(content, encoding="utf-8")
    assert read_json(run, "x.json") is None and read_json(run, "absent.json") is None


def test_skipped_items_are_counted_in_a_warning(
    session: Session, run: RunResults, task_item_ids: list[str], caplog: pytest.LogCaptureFixture
) -> None:
    """Both exports keep going and log how many items they left out."""
    (run.results_dir / f"{task_item_ids[3]}.report.json").unlink()
    (run.results_dir / f"{task_item_ids[0]}.json").unlink()
    rows = finished_rows(session, run)
    with caplog.at_level("WARNING"):
        list(csv_chunks(run, rows))
        list(jsonl_chunks(run, rows))
    assert [record.getMessage().split(" left out ")[1] for record in caplog.records] == [
        "1 unreadable item(s)",
        "1 unreadable item(s)",
    ]
