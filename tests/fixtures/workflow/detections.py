"""Shared helpers for the built-in block tests."""

from vision_workflow_builder.workflow.geometry import Box
from vision_workflow_builder.workflow.ports import Detection, DetectionsValue
from vision_workflow_builder.workflow.spec import BlockContext

CONTEXT = BlockContext("n", input_classes=frozenset({"car", "person", "bus"}))


def det(
    box: tuple[float, float, float, float] = (0, 0, 10, 10),
    class_id: str = "car",
    score: float = 0.9,
    region: str | None = None,
) -> Detection:
    """Build a detection.

    Args:
        box: ``(x0, y0, x1, y1)``.
        class_id: Class id.
        score: Confidence.
        region: Region id.

    Returns:
        The detection.
    """
    return Detection(box=Box(*box), class_id=class_id, score=score, region_id=region)


def value(*items: Detection) -> DetectionsValue:
    """Wrap detections in a port value.

    Args:
        items: The detections.

    Returns:
        The value.
    """
    return DetectionsValue(items=items)
