"""Response schemas of the prediction results endpoints."""

from typing import Any

from vision_workflow_builder.web.schemas import StrictModel


class ResultRow(StrictModel):
    """One item of a prediction, with its outcome.

    Attributes:
        item_id: Item id.
        source_name: File name of the item (``None`` when the item was deleted from the project).
        kind: ``image`` or ``video_frame`` (``None`` when the item was deleted).
        frame_index: Frame number of a video frame.
        timestamp_seconds: Time of a video frame.
        status: ``done``, ``failed`` or ``pending`` (no result yet).
        seconds: Time the worker spent on the item (``None`` when pending).
        region_count: Regions in the report.
        class_counts: Regions per class id.
        error_code: Code of the failure of a failed item.
    """

    item_id: str
    source_name: str | None
    kind: str | None
    frame_index: int | None
    timestamp_seconds: float | None
    status: str
    seconds: float | None
    region_count: int
    class_counts: dict[str, int]
    error_code: str | None


class ResultPage(StrictModel):
    """One page of the items of a prediction, in run order.

    Attributes:
        items: Rows of the page.
        next_cursor: Cursor of the next page, ``None`` on the last page.
        total: Number of items that match the filters.
        total_is_estimate: Always ``False``: the count is exact.
    """

    items: list[ResultRow]
    next_cursor: str | None
    total: int
    total_is_estimate: bool


class ResultDetail(StrictModel):
    """Everything about one item's result.

    Attributes:
        item: The item's row of the list.
        result: Result document (status, seconds, trace, error), without the raw block outputs.
        report: Report of the Output block (regions, skipped inputs and nodes), ``None`` without one.
        files: URL of each Output block file that is on disk, by ``overlay``, ``csv`` and ``json``.
    """

    item: ResultRow
    result: dict[str, Any]
    report: dict[str, Any] | None
    files: dict[str, str]


class ClassTotal(StrictModel):
    """Regions of one class over a run.

    Attributes:
        class_id: Class id.
        regions: Number of regions.
        items: Number of items that have at least one.
    """

    class_id: str
    regions: int
    items: int


class RunSummary(StrictModel):
    """Counts of a prediction.

    Attributes:
        total: Items in the run.
        done: Items finished without failure.
        failed: Items that failed.
        pending: Items without a result yet.
        with_regions: Done items with at least one region.
        nothing_found: Done items without a region.
        regions: Regions in all finished items.
        unreadable: Finished items whose result or report file is missing (left out of the exports).
        classes: Totals per class, most regions first.
    """

    total: int
    done: int
    failed: int
    pending: int
    with_regions: int
    nothing_found: int
    regions: int
    unreadable: int
    classes: list[ClassTotal]
