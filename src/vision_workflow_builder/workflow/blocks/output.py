"""Output block: the final report of a run, every region on the full original image.

Design 02 section 3 (Output / Report). The block collects the regions of its ``detections`` and
``instances`` inputs (typically Attach labels and a segmenter), the whole-image classifications of
its ``classifications`` input (Classify without crops) and the classes of its ``semantic_mask`` input
(Semantic segmentation), and builds a ``report`` value:

* ``rows``: one JSON object per region, in original-image coordinates: ``region_id``, ``source``
  (the input port the region came from), ``source_node`` and ``source_block`` (the node that
  produced the region and its block ref; ``null`` when unknown), ``class_id``, ``score``, ``box``
  ``[x0, y0, x1, y1]`` clipped to the image, ``track_id``, ``labels`` (second-stage classes
  ``{class_id, score}``) and ``mask`` (``{width, height, counts}``, RLE over the whole original
  image, ``null`` without a mask). Masks are re-projected through the geometry transforms
  (``workflow/masks.py``). A whole-image classification is one row with ``source``
  ``classifications``, the whole image as ``box``, its best class as ``class_id`` and ``score``, the
  other kept classes as ``labels`` and an id from namespace ``image``; an empty one adds no row.
  Classifications of regions (Classify after Crop) add no row of their own: Attach labels writes them
  onto their regions. A semantic mask gives one row per class present, with ``source``
  ``semantic_mask``: the class's mean probability as ``score``, the bounding box of its pixels as
  ``box``, its pixels re-projected onto the original image as ``mask`` (``null`` when
  ``include_masks`` is off), their count as ``area`` (a key only these rows have) and an id from
  namespace ``semantic``; a class with no pixel left on the image adds no row.
* ``image``: the full original image the rows refer to.
* ``skipped``: ``{input, gate}`` for every input that arrived as the empty value of a gate-skipped
  branch ("skipped by <gate>"), never an error (docs/design/02-workflow-engine.md section 5).

A region listed in both inputs is one row (the instance supplies its mask); regions are numbered with
``assign_region_ids`` so the same region has the same id in both lists. Writing the report files and
drawing the overlay is pixel/file work and belongs to the runner (``workers/report_export.py``).
No code was copied from karemdm/activelabel or karemdm/continuous-learning.
"""

from collections.abc import Mapping, Sequence

from pydantic import BaseModel, ConfigDict, JsonValue

from vision_workflow_builder.workflow.blocks.region_ids import AUTO_NAMESPACE, assign_region_ids
from vision_workflow_builder.workflow.geometry import Box
from vision_workflow_builder.workflow.masks import foreground_bounds, reproject_mask
from vision_workflow_builder.workflow.ports import (
    ClassificationsValue,
    Detection,
    DetectionsValue,
    ImageRef,
    ImageValue,
    InstancesValue,
    PortKind,
    PortValueBase,
    ReportSkip,
    ReportValue,
    RleMask,
    SemanticMaskValue,
)
from vision_workflow_builder.workflow.spec import (
    BlockCategory,
    BlockContext,
    BlockRef,
    BlockSpec,
    BlockType,
    InputOrigin,
    PortSpec,
    SkipPolicy,
)

REGION_INPUTS = ("detections", "instances", "classifications", "semantic_mask")
"""Input ports that give rows, in the order their rows are listed."""
IMAGE_NAMESPACE = "image"
"""Namespace of the region ids of whole-image classification rows."""
SEMANTIC_NAMESPACE = "semantic"
"""Namespace of the region ids of semantic mask rows."""


class OutputParams(BaseModel):
    """Parameters of Output.

    Attributes:
        include_masks: Put each region's mask (re-projected RLE) in its row.
    """

    model_config = ConfigDict(extra="forbid")
    include_masks: bool = True


def item_producers(
    origins: Sequence[InputOrigin], port: str, total: int
) -> tuple[tuple[str | None, str | None], ...]:
    """Name the node and block that produced each item of a merged input.

    Args:
        origins: Per-edge origins of the node's inputs, in merge order.
        port: Input port name.
        total: Number of items the merged input holds.

    Returns:
        ``(node_id, block)`` per item; all ``(None, None)`` when the counts do not add up.
    """
    producers = [(o.node_id, o.block) for o in origins if o.port == port for _ in range(o.count)]
    if len(producers) != total:
        return ((None, None),) * total
    return tuple(producers)


def region_row(
    region: Detection,
    source: str,
    mask: RleMask | None,
    size: tuple[int, int],
    producer: tuple[str | None, str | None] = (None, None),
) -> dict[str, JsonValue] | None:
    """Build the row of one region.

    Args:
        region: Detection with a region id, in any frame.
        source: Input port it came from.
        mask: Its mask in the frame of the detection, or ``None``.
        size: Original image ``(width, height)``.
        producer: ``(node_id, block)`` of the node that produced the region, if known.

    Returns:
        The row, or ``None`` when the region lies outside the image.
    """
    placed = region.to_original(size)
    if placed is None:
        return None
    projected = None if mask is None else reproject_mask(mask, region.transform, *size)
    return {
        "region_id": region.region_id,
        "source": source,
        "source_node": producer[0],
        "source_block": producer[1],
        "class_id": region.class_id,
        "score": region.score,
        "box": list(placed.box.as_tuple()),
        "track_id": region.track_id,
        "labels": [{"class_id": label.class_id, "score": label.score} for label in region.labels],
        "mask": None if projected is None else projected.model_dump(mode="json"),
    }


def collect_rows(
    detections: DetectionsValue | None,
    instances: InstancesValue | None,
    size: tuple[int, int],
    include_masks: bool,
    origins: Sequence[InputOrigin] = (),
) -> tuple[dict[str, JsonValue], ...]:
    """Build the rows of the regions of both inputs, one row per region id.

    Args:
        detections: Detections input, if connected.
        instances: Instances input, if connected.
        size: Original image ``(width, height)``.
        include_masks: Whether rows carry their mask.
        origins: Per-edge origins of the inputs, to name the node behind each region.

    Returns:
        Rows: the detections in input order, then the instances no detection covers.
    """
    regions = assign_region_ids(detections.items, AUTO_NAMESPACE) if detections else ()
    numbered = (
        assign_region_ids(tuple(i.detection for i in instances.items), AUTO_NAMESPACE) if instances else ()
    )
    masks = {
        region.region_id: instance.mask
        for region, instance in zip(numbered, instances.items if instances else (), strict=True)
        if include_masks
    }
    listed = {region.region_id for region in regions}
    from_detections = item_producers(origins, "detections", len(regions))
    from_instances = item_producers(origins, "instances", len(numbered))
    entries = [(region, "detections", who) for region, who in zip(regions, from_detections, strict=True)]
    entries += [
        (region, "instances", who)
        for region, who in zip(numbered, from_instances, strict=True)
        if region.region_id not in listed
    ]
    rows = (
        region_row(region, source, masks.get(region.region_id), size, who) for region, source, who in entries
    )
    return tuple(row for row in rows if row is not None)


def image_rows(
    classifications: ClassificationsValue, size: tuple[int, int], origins: Sequence[InputOrigin] = ()
) -> tuple[dict[str, JsonValue], ...]:
    """Build the rows of the whole-image classifications.

    Args:
        classifications: Classifications input.
        size: Original image ``(width, height)``.
        origins: Per-edge origins of the inputs, to name the node behind each classification.

    Returns:
        One row per non-empty classification without a region, in input order.
    """
    producers = item_producers(origins, "classifications", len(classifications.items))
    kept = [
        (item, who)
        for item, who in zip(classifications.items, producers, strict=True)
        if item.region_id is None and item.top_k
    ]
    whole = Box(0.0, 0.0, float(size[0]), float(size[1]))
    regions = assign_region_ids(
        tuple(
            Detection(
                box=whole, class_id=item.top_k[0].class_id, score=item.top_k[0].score, labels=item.top_k[1:]
            )
            for item, _ in kept
        ),
        IMAGE_NAMESPACE,
    )
    rows = (
        region_row(region, "classifications", None, size, who)
        for region, (_, who) in zip(regions, kept, strict=True)
    )
    return tuple(row for row in rows if row is not None)


def semantic_rows(
    semantic: SemanticMaskValue,
    size: tuple[int, int],
    include_masks: bool,
    origins: Sequence[InputOrigin] = (),
) -> tuple[dict[str, JsonValue], ...]:
    """Build the rows of the classes of a semantic mask.

    Args:
        semantic: Semantic mask input.
        size: Original image ``(width, height)``.
        include_masks: Whether rows carry their mask.
        origins: Per-edge origins of the inputs, to name the node behind the mask.

    Returns:
        One row per class with pixels on the original image, in mask order.
    """
    producer = next(((o.node_id, o.block) for o in origins if o.port == "semantic_mask"), (None, None))
    placed: list[tuple[Detection, RleMask]] = []
    for entry in semantic.masks:
        mask = reproject_mask(entry.mask, semantic.transform, *size)
        bounds = foreground_bounds(mask)
        if bounds is not None:
            placed.append((Detection(box=bounds, class_id=entry.class_id, score=entry.score), mask))
    regions = assign_region_ids(tuple(region for region, _ in placed), SEMANTIC_NAMESPACE)
    rows: list[dict[str, JsonValue]] = []
    for region, (_, mask) in zip(regions, placed, strict=True):
        row = region_row(region, "semantic_mask", mask if include_masks else None, size, producer)
        if row is not None:
            rows.append({**row, "area": mask.area})
    return tuple(rows)


class Output(BlockType[OutputParams]):
    """Collects the final regions on the full image into a report."""

    spec = BlockSpec(
        BlockRef("output", 1),
        BlockCategory.OUTPUT,
        OutputParams,
        inputs=(
            PortSpec("image", PortKind.IMAGE),
            PortSpec("detections", PortKind.DETECTIONS, required=False, multiple=True),
            PortSpec("instances", PortKind.INSTANCES, required=False, multiple=True),
            PortSpec("classifications", PortKind.CLASSIFICATIONS, required=False, multiple=True),
            PortSpec("semantic_mask", PortKind.SEMANTIC_MASK, required=False),
        ),
        outputs=(PortSpec("report", PortKind.REPORT),),
        skip_policy=SkipPolicy.RUN,
        max_per_workflow=1,
    )

    def run(
        self, inputs: Mapping[str, PortValueBase], params: OutputParams, context: BlockContext
    ) -> Mapping[str, PortValueBase]:
        """Build the report.

        Args:
            inputs: The ``image`` input and the connected ``detections``, ``instances``,
                ``classifications`` and ``semantic_mask`` inputs.
            params: Validated parameters.
            context: Node id and the classes around it.

        Returns:
            The ``report`` output; skipped inputs are listed in ``skipped`` and add no rows.
        """
        image = inputs["image"]
        assert isinstance(image, ImageValue)
        found = {name: inputs[name] for name in REGION_INPUTS if name in inputs}
        skipped = tuple(
            ReportSkip(input=name, gate=value.skipped_by)
            for name, value in (("image", image), *found.items())
            if value.skipped_by is not None
        )
        ref: ImageRef | None = image.image
        if ref is None:
            return {"report": ReportValue(skipped=skipped)}
        detections, instances = found.get("detections"), found.get("instances")
        assert detections is None or isinstance(detections, DetectionsValue)
        assert instances is None or isinstance(instances, InstancesValue)
        size = (ref.width, ref.height)
        rows = collect_rows(detections, instances, size, params.include_masks, context.input_origins)
        classifications = found.get("classifications")
        assert classifications is None or isinstance(classifications, ClassificationsValue)
        if classifications is not None:
            rows += image_rows(classifications, size, context.input_origins)
        semantic = found.get("semantic_mask")
        assert semantic is None or isinstance(semantic, SemanticMaskValue)
        if semantic is not None:
            rows += semantic_rows(semantic, size, params.include_masks, context.input_origins)
        return {"report": ReportValue(rows=rows, image=ref, skipped=skipped)}
