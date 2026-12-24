"""Region ids: stable, content-derived ids that are unique among the regions of one item's run.

A region id links a detection to its crop (``SubImage.source_region_id``) and to the classification
that Attach labels writes back (``Classification.region_id``), so two regions sharing an id would
receive each other's labels. Detectors number regions in their own frame (a tile detector may emit
``det-0`` in every tile), so ids are never trusted across sources.

Scheme (docs/design/02-workflow-engine.md section 6): ``r-`` plus the first 12 hex digits of the
SHA-256 of ``namespace | class | box``, where the box is in the original image rounded to 0.01 pixel.
The same input therefore always gives the same ids (cache keys stay stable) whatever the order of the
detections. Detections that share the whole key (same class and box in the same namespace) get the
suffix ``-1``, ``-2``... in descending score order (input order breaks ties).
No code was copied from karemdm/activelabel or karemdm/continuous-learning.
"""

import hashlib
from collections import Counter
from collections.abc import Sequence

from vision_workflow_builder.workflow.blocks.frames import original_boxes
from vision_workflow_builder.workflow.geometry import Box
from vision_workflow_builder.workflow.ports import Detection

AUTO_NAMESPACE = "auto"
"""Namespace of the ids that Crop and Attach labels give to detections without one. Both use it, so
they agree on the id of the same region."""

ID_PREFIX = "r-"
DIGEST_CHARS = 12
BOX_DECIMALS = 2


def content_key(namespace: str, item: Detection, box: Box) -> str:
    """Build the text an id is derived from.

    Args:
        namespace: Who numbers the region (a node id, or ``AUTO_NAMESPACE``).
        item: The detection.
        box: Its box in the original image.

    Returns:
        The namespace, class and box rounded to 0.01 pixel (no negative zero).
    """
    corners = ",".join(
        f"{round(value, BOX_DECIMALS) + 0.0:.{BOX_DECIMALS}f}" for value in (box.x0, box.y0, box.x1, box.y1)
    )
    return f"{namespace}|{item.class_id}|{corners}"


def assign_region_ids(
    items: Sequence[Detection], namespace: str, keep_unique: bool = True
) -> tuple[Detection, ...]:
    """Give every detection a region id that no other detection of the list has.

    Args:
        items: Detections, each in its own frame.
        namespace: Who numbers the regions: the node id of a block that renumbers (Stitch), or
            ``AUTO_NAMESPACE``.
        keep_unique: Keep an existing id that no other detection shares; ``False`` renumbers every
            detection (ids of different sources, such as tiles, mean nothing together).

    Returns:
        The detections in the same order. A detection that has no id, or whose id is shared, gets a
        derived one.
    """
    counts = Counter(item.region_id for item in items if item.region_id is not None)
    kept = {
        index
        for index, item in enumerate(items)
        if keep_unique and item.region_id is not None and counts[item.region_id] == 1
    }
    taken = {items[index].region_id for index in kept}
    todo = [index for index in range(len(items)) if index not in kept]
    boxes = original_boxes(items)
    groups: dict[str, list[int]] = {}
    for index in todo:
        groups.setdefault(content_key(namespace, items[index], boxes[index]), []).append(index)
    assigned: dict[int, str] = {}
    for key in sorted(groups):
        base = ID_PREFIX + hashlib.sha256(key.encode()).hexdigest()[:DIGEST_CHARS]
        suffix = 0
        for index in sorted(groups[key], key=lambda i: (-items[i].score, i)):
            candidate = base if suffix == 0 else f"{base}-{suffix}"
            while candidate in taken:
                suffix += 1
                candidate = f"{base}-{suffix}"
            taken.add(candidate)
            assigned[index] = candidate
            suffix += 1
    return tuple(
        item.model_copy(update={"region_id": assigned[index]}) if index in assigned else item
        for index, item in enumerate(items)
    )
