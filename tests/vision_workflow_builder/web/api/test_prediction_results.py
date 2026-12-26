"""Tests for vision_workflow_builder.web.api.prediction_results (results, files, summary)."""

import csv
import io
import json
import os

import pytest
from fastapi.testclient import TestClient

from .conftest import StoredRun


@pytest.fixture(autouse=True)
def no_subprocess_coverage(monkeypatch: pytest.MonkeyPatch) -> None:
    """Keep pytest-cov out of the real workers (workers are excluded from coverage).

    Args:
        monkeypatch: Pytest helper to change the environment.
    """
    for name in list(os.environ):
        if name.startswith("COV_CORE_"):
            monkeypatch.delenv(name)


def base(run: StoredRun) -> str:
    """Return the URL prefix of a run.

    Args:
        run: The stored run.

    Returns:
        ``/api/v1/predictions/<id>``.
    """
    return f"/api/v1/predictions/{run.activity_id}"


def test_results_list_every_item_in_run_order_while_the_run_waits(
    client: TestClient, stored_run: StoredRun
) -> None:
    """Finished and pending items are listed together in the paging shape of the API."""
    page = client.get(f"{base(stored_run)}/results").json()
    assert set(page) == {"items", "next_cursor", "total", "total_is_estimate"}
    assert [row["item_id"] for row in page["items"]] == stored_run.item_ids
    assert [row["status"] for row in page["items"]] == [
        "done",
        "done",
        "failed",
        "done",
        "pending",
        "pending",
    ]
    assert (page["total"], page["total_is_estimate"], page["next_cursor"]) == (6, False, None)
    first = page["items"][0]
    assert first["source_name"] == "img0.png" and first["class_counts"] == {"car": 2, "bus": 1}


def test_results_page_with_a_cursor_and_filters(client: TestClient, stored_run: StoredRun) -> None:
    """Pages follow the cursor; status and class filters narrow the total."""
    url = f"{base(stored_run)}/results"
    first = client.get(url, params={"limit": 4}).json()
    second = client.get(url, params={"limit": 4, "cursor": first["next_cursor"]}).json()
    assert [row["item_id"] for row in first["items"] + second["items"]] == stored_run.item_ids
    assert first["next_cursor"] is not None and second["next_cursor"] is None
    only_bus = client.get(url, params={"class_id": "bus", "status": "with_regions"}).json()
    assert only_bus["total"] == 2 and [row["item_id"] for row in only_bus["items"]] == [
        stored_run.item_ids[0],
        stored_run.item_ids[3],
    ]


@pytest.mark.parametrize(
    ("params", "status", "code"),
    [
        ({"cursor": "garbage"}, 400, "invalid_cursor"),
        ({"status": "sleeping"}, 422, "validation_error"),
        ({"limit": 0}, 422, "validation_error"),
    ],
)
def test_bad_paging_or_filters_use_the_error_envelope(
    client: TestClient, stored_run: StoredRun, params: dict[str, object], status: int, code: str
) -> None:
    """A malformed cursor is 400; an unknown filter value or limit is 422."""
    response = client.get(f"{base(stored_run)}/results", params=params)  # type: ignore[arg-type]
    assert (response.status_code, response.json()["code"]) == (status, code)


def test_one_item_gives_regions_trace_and_links_to_its_files(
    client: TestClient, stored_run: StoredRun
) -> None:
    """The detail holds the row, the result without raw outputs, the report and the file links."""
    item_id = stored_run.item_ids[0]
    body = client.get(f"{base(stored_run)}/results/{item_id}").json()
    assert body["item"]["region_count"] == 3 and "outputs" not in body["result"]
    assert [entry["node"] for entry in body["result"]["trace"]] == ["in"]
    assert [region["class_id"] for region in body["report"]["regions"]] == ["car", "car", "bus"]
    assert body["files"] == {
        kind: f"{base(stored_run)}/results/{item_id}/{name}"
        for kind, name in (("json", "report.json"), ("csv", "report.csv"), ("overlay", "overlay.png"))
    }
    failed = client.get(f"{base(stored_run)}/results/{stored_run.item_ids[2]}").json()
    assert failed["report"] is None and failed["files"] == {}
    assert failed["result"]["error"]["code"] == "unreadable_image"


@pytest.mark.parametrize(
    ("name", "media_type", "content"),
    [
        ("overlay.png", "image/png", b"png"),
        ("report.csv", "text/csv", b"csv"),
        ("report.json", "application/json", None),
    ],
)
def test_item_files_are_served_with_their_type(
    client: TestClient, stored_run: StoredRun, name: str, media_type: str, content: bytes | None
) -> None:
    """Each Output block file downloads with a content type and a file name."""
    item_id = stored_run.item_ids[0]
    response = client.get(f"{base(stored_run)}/results/{item_id}/{name}")
    assert response.status_code == 200 and response.headers["content-type"].startswith(media_type)
    assert f"{item_id}.{name}" in response.headers["content-disposition"]
    if content is not None:
        assert response.content == content


@pytest.mark.parametrize(
    "path", ["{failed}/report.csv", "{pending}", "{pending}/overlay.png", "nope", "nope/report.json"]
)
def test_missing_results_and_foreign_ids_are_result_not_found(
    client: TestClient, stored_run: StoredRun, path: str
) -> None:
    """A failed item has no files, a pending one no result and an id outside the run nothing at all."""
    target = path.format(failed=stored_run.item_ids[2], pending=stored_run.item_ids[5])
    response = client.get(f"{base(stored_run)}/results/{target}")
    assert (response.status_code, response.json()["code"]) == (404, "result_not_found")


def test_summary_counts_items_and_regions(client: TestClient, stored_run: StoredRun) -> None:
    """Counts per status and per class, from the index."""
    assert client.get(f"{base(stored_run)}/summary").json() == {
        "total": 6,
        "done": 3,
        "failed": 1,
        "pending": 2,
        "with_regions": 2,
        "nothing_found": 1,
        "regions": 4,
        "unreadable": 0,
        "classes": [
            {"class_id": "bus", "regions": 2, "items": 2},
            {"class_id": "car", "regions": 2, "items": 1},
        ],
    }


def test_an_unknown_activity_or_one_that_is_not_a_prediction_is_not_found(
    client: TestClient, stored_run: StoredRun
) -> None:
    """The sleeper is an activity but not a prediction."""
    for activity_id in ("nope", stored_run.sleeper_id):
        response = client.get(f"/api/v1/predictions/{activity_id}/summary")
        assert (response.status_code, response.json()["code"]) == (404, "activity_not_found")


def test_csv_export_streams_the_items_done_so_far(client: TestClient, stored_run: StoredRun) -> None:
    """While the run waits, the CSV has the finished items' regions with item columns first."""
    response = client.get(f"{base(stored_run)}/export.csv")
    assert response.status_code == 200 and response.headers["content-type"].startswith("text/csv")
    assert f"predictions-{stored_run.activity_id}.csv" in response.headers["content-disposition"]
    assert response.content.startswith(b"\xef\xbb\xbf")
    rows = list(csv.reader(io.StringIO(response.content.decode("utf-8-sig"), newline="")))
    assert rows[0][:5] == ["item_id", "source_name", "frame_index", "timestamp_seconds", "region_id"]
    assert [(row[0], row[1]) for row in rows[1:]] == [(stored_run.item_ids[0], "img0.png")] * 3 + [
        (stored_run.item_ids[3], "img3.png")
    ]


def test_jsonl_export_has_one_line_per_finished_item(client: TestClient, stored_run: StoredRun) -> None:
    """Done and failed items are lines; pending ones are not."""
    response = client.get(f"{base(stored_run)}/export.jsonl")
    assert response.status_code == 200 and response.headers["content-type"].startswith("application/x-ndjson")
    lines = [json.loads(line) for line in response.text.splitlines()]
    assert [(line["item_id"], line["status"]) for line in lines] == [
        (stored_run.item_ids[0], "done"),
        (stored_run.item_ids[1], "done"),
        (stored_run.item_ids[2], "failed"),
        (stored_run.item_ids[3], "done"),
    ]


@pytest.mark.parametrize("name", ["export.csv", "export.jsonl"])
def test_exports_of_an_unknown_run_are_not_found(client: TestClient, name: str) -> None:
    """An unknown activity answers with the error envelope, not an empty file."""
    response = client.get(f"/api/v1/predictions/nope/{name}")
    assert (response.status_code, response.json()["code"]) == (404, "activity_not_found")
