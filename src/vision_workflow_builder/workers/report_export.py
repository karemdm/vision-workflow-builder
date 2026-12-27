"""Files of the Output block for one item: report JSON, report CSV and the overlay PNG on the full image.

The Output block (``workflow/blocks/output.py``) is pure: it produces a ``ReportValue`` with every region
in original-image coordinates. This module is the pixel and file side the runner owns (design 07)::

    <activity folder>/results/<item_id>.report.json     regions (class names, RLE masks), skipped gates
    <activity folder>/results/<item_id>.report.csv      one row per region (UTF-8 with a BOM for Excel)
    <activity folder>/results/<item_id>.overlay.png     the original image with boxes, labels and masks

Rows of a semantic mask (``source`` ``semantic_mask``, one per class) are drawn as their tinted pixels and
their caption only: the bounding box of every pixel of a class says nothing about where the class is.

All three are written atomically next to ``<item_id>.json`` (same folder as the runner's results).
Adapted from karemdm/continuous-learning (Apache-2.0): the CSV conventions of ``data/export/results.py``
(UTF-8 with a BOM, one row per answer with a score) and the mask painting of
``ml/workers/_mask_view.py`` (masks painted with Pillow); and from karemdm/activelabel (Apache-2.0): the
``csv.writer`` with LF line ends of ``exporting/csv_manifest.py``.
"""

import csv
import hashlib
import io
import json
import math
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw, ImageFont

from vision_workflow_builder.workers.file_retry import replace_with_retry
from vision_workflow_builder.workers.oriented_image import load_oriented
from vision_workflow_builder.workflow.classes import ClassCatalog
from vision_workflow_builder.workflow.executor import ExecutionResult, NodeStatus
from vision_workflow_builder.workflow.freezing import thaw
from vision_workflow_builder.workflow.masks import flatten
from vision_workflow_builder.workflow.ports import ReportValue, RleMask

REPORT_VERSION = 1
OUTPUT_BLOCK = "output"
SUFFIXES = {"json": ".report.json", "csv": ".report.csv", "overlay": ".overlay.png"}
CSV_COLUMNS = (
    "region_id",
    "source",
    "source_node",
    "source_block",
    "class_id",
    "class_name",
    "score",
    "x0",
    "y0",
    "x1",
    "y1",
    "track_id",
    "labels",
    "mask_area",
)
PALETTE = (
    (230, 25, 75),
    (60, 180, 75),
    (0, 130, 200),
    (245, 130, 48),
    (145, 30, 180),
    (70, 240, 240),
    (240, 50, 230),
    (210, 245, 60),
    (0, 128, 128),
    (170, 110, 40),
)
MASK_OPACITY = 0.45
FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")
UNBOXED_SOURCES = frozenset({"semantic_mask"})
"""Row sources drawn without a box (see the module docstring)."""


def find_report(result: ExecutionResult) -> tuple[str, ReportValue] | None:
    """Find the report of the Output block in the outputs of one run.

    Args:
        result: Execution result.

    Returns:
        The node id and report of the first ``output`` node, or ``None`` when the workflow has none.
    """
    for planned in result.plan.nodes:
        if planned.block.type == OUTPUT_BLOCK:
            value = result.outputs[planned.node_id].get("report")
            if isinstance(value, ReportValue):
                return planned.node_id, value
    return None


def class_name(catalog: ClassCatalog, class_id: str) -> str:
    """Name a class, falling back to its id when the catalog does not know it.

    Args:
        catalog: Project class catalog.
        class_id: Class id.

    Returns:
        The display name.
    """
    return catalog.name_of(class_id) if class_id in catalog else class_id


def named_regions(report: ReportValue, catalog: ClassCatalog) -> list[dict[str, Any]]:
    """Copy the rows of a report adding the class names.

    Args:
        report: The report.
        catalog: Project class catalog.

    Returns:
        One plain dict per region with ``class_name`` (and ``name`` in each label) added.
    """
    regions: list[dict[str, Any]] = []
    for row in report.rows:
        region: dict[str, Any] = thaw(row)
        region["class_name"] = class_name(catalog, str(region["class_id"]))
        for label in region.get("labels", []):
            label["class_name"] = class_name(catalog, str(label["class_id"]))
        regions.append(region)
    return regions


def skipped_nodes(result: ExecutionResult) -> list[dict[str, str]]:
    """List the nodes that a gate skipped in this run.

    Args:
        result: Execution result.

    Returns:
        ``{node, block, gate}`` per skipped node, in execution order.
    """
    return [
        {"node": entry.node_id, "block": str(result.plan.node(entry.node_id).block), "gate": entry.skipped_by}
        for entry in result.trace
        if entry.status is NodeStatus.SKIPPED and entry.skipped_by is not None
    ]


def report_document(
    item_id: str,
    node_id: str,
    report: ReportValue,
    regions: Sequence[Mapping[str, Any]],
    skipped: Sequence[Mapping[str, str]],
) -> dict[str, Any]:
    """Build the report JSON of one item.

    Args:
        item_id: Item id.
        node_id: Id of the Output node.
        report: The report value.
        regions: Rows with class names (see :func:`named_regions`).
        skipped: Nodes skipped by a gate (see :func:`skipped_nodes`).

    Returns:
        ``{version, item_id, node, image, skipped_by, regions, skipped_inputs, skipped_nodes}``;
        ``skipped_by`` is the gate that skipped the Output block itself (``None`` normally).
    """
    return {
        "version": REPORT_VERSION,
        "item_id": item_id,
        "node": node_id,
        "image": None if report.image is None else report.image.model_dump(mode="json"),
        "skipped_by": report.skipped_by,
        "regions": list(regions),
        "skipped_inputs": [entry.model_dump(mode="json") for entry in report.skipped],
        "skipped_nodes": list(skipped),
    }


def safe_cell(value: str | float) -> str | float:
    """Defuse a text cell that a spreadsheet would read as a formula (CSV injection).

    Args:
        value: Cell value.

    Returns:
        Text starting with ``=``, ``+``, ``-``, ``@``, a tab or a carriage return gets a leading ``'``;
        anything else (numbers included) is returned unchanged.
    """
    if isinstance(value, str) and value.startswith(FORMULA_PREFIXES):
        return "'" + value
    return value


def labels_cell(labels: Sequence[Mapping[str, Any]]) -> str:
    """Encode the attached labels of a region in one CSV cell.

    Args:
        labels: Labels with class names.

    Returns:
        A JSON array of ``{"class_name", "score"}`` (score rounded to 4 decimals), which stays
        unambiguous whatever characters a class name holds; empty text without labels.
    """
    if not labels:
        return ""
    return json.dumps(
        [{"class_name": label["class_name"], "score": round(label["score"], 4)} for label in labels],
        ensure_ascii=False,
    )


def csv_rows(regions: Sequence[Mapping[str, Any]]) -> list[list[str | float]]:
    """Build the CSV rows of the regions, with every text cell defused against formulas.

    Args:
        regions: Rows with class names (see :func:`named_regions`).

    Returns:
        One list per region, in the order of ``CSV_COLUMNS``: ``labels`` is a JSON array of
        ``{"class_name", "score"}`` (see :func:`labels_cell`), ``source_node``/``source_block`` name the
        producing node (empty when unknown) and ``mask_area`` the foreground pixels (empty without a
        mask). Text cells that start with ``= + - @``, a tab or a carriage return are prefixed with ``'``
        (see :func:`safe_cell`).
    """
    rows: list[list[str | float]] = []
    for region in regions:
        x0, y0, x1, y1 = region["box"]
        mask = region.get("mask")
        area = "" if mask is None else sum(mask["counts"][1::2])
        track = "" if region.get("track_id") is None else region["track_id"]
        values = (
            region["region_id"],
            region["source"],
            region.get("source_node") or "",
            region.get("source_block") or "",
            region["class_id"],
            region["class_name"],
            f"{region['score']:.4f}",
            x0,
            y0,
            x1,
            y1,
            track,
            labels_cell(region["labels"]),
            area,
        )
        rows.append([safe_cell(value) for value in values])
    return rows


def report_csv(regions: Sequence[Mapping[str, Any]]) -> str:
    """Build the CSV of the regions.

    Args:
        regions: Rows with class names (see :func:`named_regions`).

    Returns:
        CSV text with a header and one line per region (see :func:`csv_rows` for the cells).
    """
    out = io.StringIO()
    writer = csv.writer(out, lineterminator="\n")
    writer.writerow(CSV_COLUMNS)
    writer.writerows(csv_rows(regions))
    return out.getvalue()


def region_summary(result: ExecutionResult) -> tuple[int, dict[str, int]]:
    """Count the regions of the report of one run, in total and per class.

    Args:
        result: Execution result.

    Returns:
        The number of regions and the number per class id; ``(0, {})`` without an Output block.
    """
    found = find_report(result)
    if found is None:
        return 0, {}
    per_class: dict[str, int] = {}
    for row in found[1].rows:
        class_id = str(row["class_id"])
        per_class[class_id] = per_class.get(class_id, 0) + 1
    return len(found[1].rows), per_class


def class_color(class_id: str) -> tuple[int, int, int]:
    """Pick a stable colour for a class.

    Args:
        class_id: Class id.

    Returns:
        An RGB colour of the palette.
    """
    return PALETTE[int(hashlib.sha256(class_id.encode()).hexdigest()[:8], 16) % len(PALETTE)]


def mask_image(mask: Mapping[str, Any]) -> Image.Image:
    """Turn a stored RLE mask into an 8-bit image (255 for foreground).

    Args:
        mask: ``{width, height, counts}`` as the report stores it.

    Returns:
        The mask image.
    """
    rle = RleMask(width=mask["width"], height=mask["height"], counts=tuple(mask["counts"]))
    data = bytes(flatten(rle).translate(bytes.maketrans(b"\x01", b"\xff")))
    return Image.frombytes("L", (rle.width, rle.height), data)


def paint_mask(canvas: Image.Image, mask: Mapping[str, Any], color: tuple[int, int, int]) -> None:
    """Tint the mask's pixels on the canvas (only its bounding box is blended).

    Args:
        canvas: RGB image, changed in place.
        mask: Stored RLE mask over the whole canvas.
        color: Tint.
    """
    pixels = mask_image(mask)
    bounds = pixels.getbbox()
    if bounds is None or pixels.size != canvas.size:
        return
    tint = Image.blend(canvas.crop(bounds), Image.new("RGB", pixels.crop(bounds).size, color), MASK_OPACITY)
    canvas.paste(tint, bounds[:2], mask=pixels.crop(bounds))


def caption_of(region: Mapping[str, Any]) -> str:
    """Write the text drawn on a region.

    Args:
        region: Row with class names.

    Returns:
        ``class score`` followed by the attached labels, ``class score > label score``.
    """
    text = f"{region['class_name']} {region['score']:.2f}"
    for label in region["labels"]:
        text += f" > {label['class_name']} {label['score']:.2f}"
    return text


def draw_overlay(image: Image.Image, regions: Sequence[Mapping[str, Any]]) -> Image.Image:
    """Draw masks, boxes and captions of every region on the full image.

    Args:
        image: The original image.
        regions: Rows with class names, in original coordinates.

    Returns:
        A new RGB image of the same size. Corners are rounded outwards to whole pixels, so a box
        narrower or shorter than one pixel is drawn one pixel wide instead of failing. Rows of
        ``UNBOXED_SOURCES`` get their caption but no box.
    """
    canvas = image.convert("RGB")
    for region in regions:
        if region.get("mask") is not None:
            paint_mask(canvas, region["mask"], class_color(region["class_id"]))
    draw, font = ImageDraw.Draw(canvas), ImageFont.load_default()
    thickness = max(1, round(min(canvas.size) / 400))
    for region in regions:
        color = class_color(region["class_id"])
        x0, y0, x1, y1 = region["box"]
        left_edge, top_edge = math.floor(x0), math.floor(y0)
        corners = (left_edge, top_edge, max(left_edge, math.ceil(x1) - 1), max(top_edge, math.ceil(y1) - 1))
        if region.get("source") not in UNBOXED_SOURCES:
            draw.rectangle(corners, outline=color, width=thickness)
        text_box = draw.textbbox((x0, y0), caption_of(region), font=font)
        top = max(0, int(y0) - (text_box[3] - text_box[1]) - 2)
        left = int(x0)
        draw.rectangle(
            (left, top, left + text_box[2] - text_box[0] + 2, top + text_box[3] - text_box[1] + 2), fill=color
        )
        draw.text((left + 1, top - text_box[1] + 1), caption_of(region), fill=(255, 255, 255), font=font)
    return canvas


def write_atomic(target: Path, data: bytes) -> None:
    """Write a file atomically, replacing an older one.

    Args:
        target: Destination (its folder is created).
        data: Content.
    """
    target.parent.mkdir(parents=True, exist_ok=True)
    temporary = target.with_name(target.name + ".tmp")
    temporary.write_bytes(data)
    replace_with_retry(temporary, target)


def export_report(
    results_dir: Path,
    item: Mapping[str, str],
    result: ExecutionResult,
    catalog: ClassCatalog,
) -> dict[str, str]:
    """Write the report JSON, CSV and overlay of one item when the workflow has an Output block.

    Args:
        results_dir: Folder of the item results (``<activity>/results``).
        item: The item (``item_id`` and ``path`` of its image).
        result: Execution result.
        catalog: Project class catalog.

    Returns:
        File names (relative to ``results_dir``) by ``json``, ``csv`` and ``overlay``; empty when
        the workflow has no Output block.

    Raises:
        OSError: When the image cannot be read or a file cannot be written.
    """
    found = find_report(result)
    if found is None:
        return {}
    node_id, report = found
    regions = named_regions(report, catalog)
    document = report_document(item["item_id"], node_id, report, regions, skipped_nodes(result))
    names = {kind: item["item_id"] + suffix for kind, suffix in SUFFIXES.items()}
    overlay = draw_overlay(load_oriented(item["path"]), regions)
    png = io.BytesIO()
    overlay.save(png, format="PNG")
    write_atomic(results_dir / names["overlay"], png.getvalue())
    write_atomic(results_dir / names["csv"], b"\xef\xbb\xbf" + report_csv(regions).encode("utf-8"))
    write_atomic(results_dir / names["json"], json.dumps(document).encode("utf-8"))
    return names
