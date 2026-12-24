"""Attach labels block: write second-stage classifications onto the first-stage regions.

Closes the cascade Detect -> Crop -> Classify -> Attach labels. A classification belongs to the
region named by its ``region_id`` (the crop's source link); its best ``top_k`` classes with a score
of at least ``min_score`` are stored in ``Detection.labels``. Every region comes out re-projected to
the original image, so the first-stage class and the second-stage labels share full-image
coordinates.
Merge rule (docs/design/02-workflow-engine.md §5), block policy ``run``: a region with no usable
classification (its crop was never classified, the classify branch was skipped by a gate, the
classification is empty or no class reaches ``min_score``) passes through unchanged (keeping any
labels it already has), only re-projected. A region without a unique ``region_id`` gets the same
content-derived id Crop gave its crop (``assign_region_ids``), so labels reach exactly their region.
The classes of a classification are ranked by descending score before ``top_k`` is applied.
When two classifications name the same region the first one with a usable label wins (an empty
or too weak one does not block a later one); classifications of unknown regions or of the whole
image are ignored. When the regions input itself is
a skipped value the output is its empty value, still marked with the gate that skipped it.
No code was copied from karemdm/activelabel or karemdm/continuous-learning.
"""

from collections.abc import Mapping

from pydantic import BaseModel, ConfigDict, Field

from vision_workflow_builder.workflow.blocks.region_ids import AUTO_NAMESPACE, assign_region_ids
from vision_workflow_builder.workflow.ports import (
    Classification,
    ClassificationsValue,
    ClassScore,
    Detection,
    DetectionsValue,
    PortKind,
    PortValueBase,
)
from vision_workflow_builder.workflow.spec import (
    BlockCategory,
    BlockContext,
    BlockRef,
    BlockSpec,
    BlockType,
    PortSpec,
    SkipPolicy,
)


class AttachLabelsParams(BaseModel):
    """Parameters of Attach labels.

    Attributes:
        top_k: How many of the best classes of each classification are attached.
        min_score: Classes scoring below this are not attached.
    """

    model_config = ConfigDict(extra="forbid")
    top_k: int = Field(default=1, ge=1, le=100)
    min_score: float = Field(default=0.0, ge=0.0, le=1.0)


def labels_by_region(
    classifications: ClassificationsValue, params: AttachLabelsParams
) -> dict[str, tuple[ClassScore, ...]]:
    """Pick the labels to attach to each region.

    Args:
        classifications: Second-stage classifications.
        params: Validated parameters.

    Returns:
        Labels per region id; regions without any usable label are absent.
    """
    labels: dict[str, tuple[ClassScore, ...]] = {}
    for item in classifications.items:
        if item.region_id is None or item.region_id in labels:
            continue
        best = pick_labels(item, params)
        if best:
            labels[item.region_id] = best
    return labels


def pick_labels(item: Classification, params: AttachLabelsParams) -> tuple[ClassScore, ...]:
    """Take the best classes of one classification.

    Args:
        item: A classification.
        params: Validated parameters.

    Returns:
        Up to ``top_k`` classes scoring at least ``min_score``, best first (equal scores keep the
        classification's order, whatever order ``top_k`` came in).
    """
    ranked = sorted(item.top_k, key=lambda score: -score.score)
    return tuple(score for score in ranked if score.score >= params.min_score)[: params.top_k]


class AttachLabels(BlockType[AttachLabelsParams]):
    """Writes second-stage classes onto the first-stage regions."""

    spec = BlockSpec(
        BlockRef("attach_labels", 1),
        BlockCategory.REGIONS,
        AttachLabelsParams,
        inputs=(
            PortSpec("detections", PortKind.DETECTIONS),
            PortSpec("classifications", PortKind.CLASSIFICATIONS),
        ),
        outputs=(PortSpec("detections", PortKind.DETECTIONS),),
        skip_policy=SkipPolicy.RUN,
    )

    def run(
        self, inputs: Mapping[str, PortValueBase], params: AttachLabelsParams, context: BlockContext
    ) -> Mapping[str, PortValueBase]:
        """Attach the labels and re-project every region to the original image.

        Args:
            inputs: The ``detections`` and ``classifications`` inputs.
            params: Validated parameters.
            context: Node id and the classes around it.

        Returns:
            The ``detections`` output, in input order.
        """
        regions, classes = inputs["detections"], inputs["classifications"]
        assert isinstance(regions, DetectionsValue) and isinstance(classes, ClassificationsValue)
        if regions.is_skipped:
            return {"detections": DetectionsValue(skipped_by=regions.skipped_by)}
        labels = {} if classes.is_skipped else labels_by_region(classes, params)
        items: list[Detection] = []
        for region in assign_region_ids(regions.items, AUTO_NAMESPACE):
            attached = region.model_copy(update={"labels": labels.get(region.region_id or "", region.labels)})
            reprojected = attached.to_original()
            assert reprojected is not None  # no clipping asked, so a box is always left
            items.append(reprojected)
        return {"detections": DetectionsValue(items=tuple(items))}
