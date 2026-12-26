"""Tests for vision_workflow_builder.tasks.prediction_results."""

from pathlib import Path
from typing import cast

import pytest
from sqlalchemy.orm import Session

from vision_workflow_builder.activities.kinds import WORKFLOW_RUN_KIND
from vision_workflow_builder.activities.runner import ActivityRunner
from vision_workflow_builder.core.errors import AppError
from vision_workflow_builder.storage.pagination import InvalidCursorError
from vision_workflow_builder.tasks.errors import TaskError
from vision_workflow_builder.tasks.prediction_results import (
    RunResults,
    StatusFilter,
    item_detail,
    item_file_path,
    list_results,
    matches,
    open_run,
    run_summary,
)

from .conftest import RUN_ID, FakeRunner, region, write_run


def opened(activities_dir: Path, kind: str = WORKFLOW_RUN_KIND) -> RunResults:
    """Open the run the tests write.

    Args:
        activities_dir: Parent folder of the activity folders.
        kind: Kind the fake runner gives the activity.

    Returns:
        The opened run.
    """
    return open_run(cast(ActivityRunner, FakeRunner(kind)), activities_dir, RUN_ID)


@pytest.fixture
def run(task_item_ids: list[str], tmp_path: Path) -> RunResults:
    """Write a run of six items: two with regions, one empty, one failed, two not run yet.

    Args:
        task_item_ids: Item ids of the task.
        tmp_path: Temporary folder.

    Returns:
        The opened run.
    """
    ids = task_item_ids
    finished = {
        ids[0]: [region("car"), region("car"), region("bus")],
        ids[1]: [],
        ids[2]: None,
        ids[3]: [region("bus")],
    }
    write_run(tmp_path, ids, finished)
    return opened(tmp_path)


def test_open_run_reads_the_items_in_order_and_the_index(run: RunResults, task_item_ids: list[str]) -> None:
    """The run lists every item, pending ones included, and the index only the finished ones."""
    assert run.item_ids == task_item_ids
    assert sorted(run.index) == sorted(task_item_ids[:4])


def test_open_run_refuses_what_is_not_a_prediction_or_has_no_input(tmp_path: Path) -> None:
    """Another kind of activity is not found; a folder without input.json is ``result_not_found``."""
    with pytest.raises(AppError) as other:
        opened(tmp_path, "data.import")
    assert other.value.code == "activity_not_found"
    with pytest.raises(TaskError) as missing:
        opened(tmp_path)
    assert missing.value.code == "result_not_found"


@pytest.mark.parametrize(
    ("status", "class_id", "positions"),
    [
        (None, None, [0, 1, 2, 3, 4, 5]),
        ("done", None, [0, 1, 3]),
        ("failed", None, [2]),
        ("pending", None, [4, 5]),
        ("with_regions", None, [0, 3]),
        ("nothing_found", None, [1]),
        (None, "bus", [0, 3]),
        (None, "car", [0]),
        ("with_regions", "car", [0]),
        ("pending", "car", []),
        (None, "truck", []),
    ],
)
def test_filters_keep_run_order(
    session: Session,
    run: RunResults,
    task_item_ids: list[str],
    status: StatusFilter | None,
    class_id: str | None,
    positions: list[int],
) -> None:
    """Status and class filters combine; the matching items stay in run order with an exact total."""
    page = list_results(session, run, status, class_id, 50, None)
    assert [row["item_id"] for row in page["items"]] == [task_item_ids[index] for index in positions]
    assert (page["total"], page["total_is_estimate"], page["next_cursor"]) == (len(positions), False, None)


def test_rows_carry_names_counts_and_pending_defaults(
    session: Session, run: RunResults, task_item_ids: list[str]
) -> None:
    """A done row has the counts of the index; a pending one has none; names come from the database."""
    rows = {row["item_id"]: row for row in list_results(session, run, None, None, 50, None)["items"]}
    assert rows[task_item_ids[0]] == {
        "item_id": task_item_ids[0],
        "source_name": "img0.png",
        "kind": "image",
        "frame_index": None,
        "timestamp_seconds": None,
        "status": "done",
        "seconds": 0.5,
        "region_count": 3,
        "class_counts": {"car": 2, "bus": 1},
        "error_code": None,
    }
    assert (
        rows[task_item_ids[2]]["status"] == "failed"
        and rows[task_item_ids[2]]["error_code"] == "unreadable_image"
    )
    assert rows[task_item_ids[5]]["status"] == "pending" and rows[task_item_ids[5]]["seconds"] is None


def test_cursor_paging_walks_the_filtered_list_and_rejects_a_foreign_cursor(
    session: Session, run: RunResults, task_item_ids: list[str]
) -> None:
    """Pages of two follow each other to the end; a malformed cursor is refused."""
    seen: list[str] = []
    cursor = None
    while True:
        page = list_results(session, run, None, None, 2, cursor)
        seen.extend(row["item_id"] for row in page["items"])
        cursor = page["next_cursor"]
        if cursor is None:
            break
    assert seen == task_item_ids
    with pytest.raises(InvalidCursorError):
        list_results(session, run, None, None, 2, "nope")


def test_an_item_that_left_the_project_is_listed_without_a_name(
    session: Session, task_item_ids: list[str], tmp_path: Path
) -> None:
    """Results outlive their items: the row keeps the id and has no name."""
    write_run(tmp_path, ["gone1", *task_item_ids[:1]], {"gone1": []})
    page = list_results(session, opened(tmp_path), None, None, 50, None)
    first = page["items"][0]
    assert (first["item_id"], first["source_name"], first["kind"]) == ("gone1", None, None)


def test_matches_needs_an_entry_for_a_class_filter() -> None:
    """A pending item never matches a class filter."""
    assert matches(None, None, "car") is False and matches(None, "pending", None) is True


def test_item_detail_gives_the_row_the_result_without_raw_outputs_and_the_report(
    session: Session, run: RunResults, task_item_ids: list[str]
) -> None:
    """One call has everything the viewer needs; a failed item has no report and no files."""
    done = item_detail(session, run, task_item_ids[0])
    assert done["item"]["source_name"] == "img0.png" and done["item"]["region_count"] == 3
    assert done["result"]["status"] == "done" and "outputs" not in done["result"]
    assert done["result"]["trace"][0]["node"] == "in"
    assert [r["class_id"] for r in done["report"]["regions"]] == ["car", "car", "bus"]
    assert done["files"] == ["json", "csv", "overlay"]
    failed = item_detail(session, run, task_item_ids[2])
    assert (
        failed["report"] is None
        and failed["files"] == []
        and failed["result"]["error"]["code"] == "unreadable_image"
    )


@pytest.mark.parametrize("position", [4, 99])
def test_item_detail_refuses_a_pending_item_and_an_item_of_another_run(
    session: Session, run: RunResults, task_item_ids: list[str], position: int
) -> None:
    """No result file yet, or an id that is not in the run, is ``result_not_found``."""
    item_id = task_item_ids[position] if position < len(task_item_ids) else "../../secret"
    with pytest.raises(TaskError) as error:
        item_detail(session, run, item_id)
    assert error.value.code == "result_not_found" and error.value.params["item_id"] == item_id


def test_item_files_resolve_inside_the_results_folder_for_run_members_only(
    run: RunResults, task_item_ids: list[str]
) -> None:
    """Only a member item gives a path, always built from its id; a missing file is not found."""
    overlay = item_file_path(run, task_item_ids[0], "overlay")
    assert overlay == run.results_dir / f"{task_item_ids[0]}.overlay.png" and overlay.read_bytes() == b"png"
    for item_id in (task_item_ids[2], task_item_ids[5], "..", "x/../y"):
        with pytest.raises(TaskError) as error:
            item_file_path(run, item_id, "csv")
        assert error.value.code == "result_not_found"


def test_summary_counts_statuses_and_regions_per_class(run: RunResults) -> None:
    """Counts follow the index; classes are ordered by regions."""
    assert run_summary(run) == {
        "total": 6,
        "done": 3,
        "failed": 1,
        "pending": 2,
        "with_regions": 2,
        "nothing_found": 1,
        "regions": 4,
        "classes": [
            {"class_id": "bus", "regions": 2, "items": 2},
            {"class_id": "car", "regions": 2, "items": 1},
        ],
    }
