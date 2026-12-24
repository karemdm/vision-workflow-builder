"""Geometry of the workflow engine: affine transform chains, boxes, polygons and tiling.

Adapted from karemdm/activelabel (Apache-2.0).

Normative rules (docs/design/02-workflow-engine.md §6):

* Coordinates are continuous pixel coordinates as ``float`` (IEEE double), origin at the top-left
  corner of the top-left pixel, ``x`` to the right, ``y`` down. Pixel ``(col, row)`` covers
  ``[col, col + 1) x [row, row + 1)`` and its centre is ``(col + 0.5, row + 0.5)``.
* Boxes are half-open: ``[x0, x1) x [y0, y1)``.
* A transform **step** is a 2x3 affine matrix mapping a parent frame to a child frame (crop offset,
  pad, resize, flip). A **chain** lists the steps from the original image to the current frame;
  re-projection to the original image applies the inverse of the composed chain.
* Resize scales continuous coordinates by ``dst / src`` per axis (corner-aligned), so the corner
  ``(W, H)`` of the source maps to the corner of the destination.
* A box maps to the axis-aligned bounding box of its four mapped corners (exact for crops, pads,
  resizes and flips). Clipping limits geometry to ``[0, W] x [0, H]`` of the target image and drops
  what has no area left.
* Rasterising follows "pixel centre inside": a pixel belongs to a region when its centre is inside.
* Integer values derived from ratios (letterbox size, tile step) are rounded half up, never with
  banker's rounding, so results do not depend on the parity of the halfway value.
"""

import math
from collections.abc import Sequence
from dataclasses import dataclass
from fractions import Fraction

from vision_workflow_builder.workflow.errors import WorkflowError, WorkflowErrorCode

DETERMINANT_EPSILON = 1e-12
"""Affine matrices whose determinant is at most this *relative* to the size of the linear part cannot
be inverted: ``|det| <= DETERMINANT_EPSILON * scale**2`` with ``scale`` the largest linear coefficient.
A chain of heavy but valid downscales (about ``1e-6`` per axis) therefore inverts; a singular matrix
does not."""

AFFINE_FIELDS = ("a", "b", "c", "d", "e", "f")
BOX_FIELDS = ("x0", "y0", "x1", "y1")

CUT_EDGE_PIXELS = 2.0

MAX_TILES = 100_000
"""Most tiles one slicing may produce; more means a tile far too small for the image."""

OVERLAP_DENOMINATOR = 10_000
"""Overlap ratios are read as fractions with at most this denominator, so ``0.2`` is exactly ``1/5``."""
"""A box within this many pixels of an inner side of its tile counts as cut by the tile."""

Point = tuple[float, float]
Polygon = tuple[Point, ...]


class GeometryError(WorkflowError):
    """A geometric value is invalid or a transform cannot be inverted."""

    def __init__(self, code: WorkflowErrorCode, message: str) -> None:
        """Create the error.

        Args:
            code: ``DEGENERATE_TRANSFORM`` or ``INVALID_GEOMETRY``.
            message: What is wrong.
        """
        super().__init__(code, message)


def round_half_up(value: float) -> int:
    """Round to the nearest integer, halves going up (``2.5 -> 3``, ``-2.5 -> -2``).

    Args:
        value: Number to round.

    Returns:
        The rounded integer.
    """
    return math.floor(value + 0.5)


def half_up_ratio(numerator: int, denominator: int) -> int:
    """Round ``numerator / denominator`` half up with exact integer arithmetic.

    Args:
        numerator: Non-negative numerator.
        denominator: Positive denominator.

    Returns:
        The rounded quotient.
    """
    return (2 * numerator + denominator) // (2 * denominator)


def canonical_float(value: float) -> float:
    """Return a number as a float whose zero is always ``+0.0``, so equal values hash equally.

    Args:
        value: Number to convert.

    Returns:
        ``float(value)``, with ``-0.0`` replaced by ``0.0``.
    """
    return float(value) + 0.0


def require_finite(values: Sequence[float], what: str) -> None:
    """Refuse NaN and infinite numbers.

    Args:
        values: Numbers to check.
        what: Name of the value, for the message.

    Raises:
        GeometryError: If a number is not finite.
    """
    if not all(math.isfinite(value) for value in values):
        raise GeometryError(WorkflowErrorCode.INVALID_GEOMETRY, f"{what} has a non-finite number: {values}")


@dataclass(frozen=True)
class Affine:
    """A 2x3 affine matrix ``x' = a*x + b*y + c``, ``y' = d*x + e*y + f``.

    Attributes:
        a: Row 0, column 0.
        b: Row 0, column 1.
        c: Row 0, translation.
        d: Row 1, column 0.
        e: Row 1, column 1.
        f: Row 1, translation.
    """

    a: float = 1.0
    b: float = 0.0
    c: float = 0.0
    d: float = 0.0
    e: float = 1.0
    f: float = 0.0

    def __post_init__(self) -> None:
        """Store every coefficient as a float (``-0.0`` becomes ``0.0``) and check it is finite.

        Raises:
            GeometryError: If a coefficient is NaN or infinite.
        """
        for name, value in zip(AFFINE_FIELDS, self.as_tuple(), strict=True):
            object.__setattr__(self, name, canonical_float(value))
        require_finite(self.as_tuple(), "affine matrix")

    @classmethod
    def from_sequence(cls, values: Sequence[float]) -> "Affine":
        """Build a matrix from its six coefficients ``(a, b, c, d, e, f)``.

        Args:
            values: The six coefficients, row by row.

        Returns:
            The matrix.

        Raises:
            GeometryError: If there are not exactly six coefficients.
        """
        if len(values) != 6:
            raise GeometryError(WorkflowErrorCode.INVALID_GEOMETRY, f"an affine needs 6 numbers: {values}")
        a, b, c, d, e, f = (float(value) for value in values)
        return cls(a, b, c, d, e, f)

    def as_tuple(self) -> tuple[float, float, float, float, float, float]:
        """Return the six coefficients row by row.

        Returns:
            ``(a, b, c, d, e, f)``.
        """
        return (self.a, self.b, self.c, self.d, self.e, self.f)

    @property
    def determinant(self) -> float:
        """Return the determinant of the linear part.

        Returns:
            ``a*e - b*d``.
        """
        return self.a * self.e - self.b * self.d

    def apply(self, point: Point) -> Point:
        """Map a point.

        Args:
            point: ``(x, y)`` in the source frame.

        Returns:
            ``(x, y)`` in the target frame.
        """
        x, y = point
        return (self.a * x + self.b * y + self.c, self.d * x + self.e * y + self.f)

    def then(self, other: "Affine") -> "Affine":
        """Compose: apply this matrix first, then ``other``.

        Args:
            other: Matrix applied second.

        Returns:
            The matrix of ``other ∘ self``.
        """
        return Affine(
            other.a * self.a + other.b * self.d,
            other.a * self.b + other.b * self.e,
            other.a * self.c + other.b * self.f + other.c,
            other.d * self.a + other.e * self.d,
            other.d * self.b + other.e * self.e,
            other.d * self.c + other.e * self.f + other.f,
        )

    def inverse(self) -> "Affine":
        """Return the inverse matrix.

        Returns:
            The matrix that undoes this one.

        Raises:
            GeometryError: If the matrix is singular.
        """
        det = self.determinant
        scale = max(abs(self.a), abs(self.b), abs(self.d), abs(self.e))
        if abs(det) <= DETERMINANT_EPSILON * scale * scale:
            raise GeometryError(
                WorkflowErrorCode.DEGENERATE_TRANSFORM, f"cannot invert a singular transform {self}"
            )
        ia, ib = self.e / det, -self.b / det
        id_, ie = -self.d / det, self.a / det
        return Affine(ia, ib, -(ia * self.c + ib * self.f), id_, ie, -(id_ * self.c + ie * self.f))

    def is_close(self, other: "Affine", tolerance: float = 1e-9) -> bool:
        """Compare two matrices coefficient by coefficient.

        Args:
            other: Matrix to compare with.
            tolerance: Largest allowed absolute difference.

        Returns:
            ``True`` when every coefficient differs by at most ``tolerance``.
        """
        return all(
            abs(mine - theirs) <= tolerance
            for mine, theirs in zip(self.as_tuple(), other.as_tuple(), strict=True)
        )


IDENTITY = Affine()


def crop_step(x0: float, y0: float) -> Affine:
    """Return the step into a crop (or tile) whose top-left corner is ``(x0, y0)`` in the parent.

    Args:
        x0: Left edge of the crop in parent coordinates.
        y0: Top edge of the crop in parent coordinates.

    Returns:
        The translation by ``(-x0, -y0)``.
    """
    return Affine(c=-float(x0), f=-float(y0))  # Affine turns -0.0 into 0.0


def pad_step(left: float, top: float) -> Affine:
    """Return the step into a padded image with ``left`` and ``top`` pixels added.

    Args:
        left: Pixels added on the left.
        top: Pixels added on top.

    Returns:
        The translation by ``(left, top)``.
    """
    return Affine(c=float(left), f=float(top))


def resize_step(src_width: float, src_height: float, dst_width: float, dst_height: float) -> Affine:
    """Return the step of a resize from ``src`` size to ``dst`` size (corner-aligned scaling).

    Args:
        src_width: Width before the resize.
        src_height: Height before the resize.
        dst_width: Width after the resize.
        dst_height: Height after the resize.

    Returns:
        The scaling by ``(dst_width / src_width, dst_height / src_height)``.

    Raises:
        GeometryError: If a size is not positive.
    """
    if min(src_width, src_height, dst_width, dst_height) <= 0:
        raise GeometryError(
            WorkflowErrorCode.INVALID_GEOMETRY,
            f"resize sizes must be positive: {src_width}x{src_height} -> {dst_width}x{dst_height}",
        )
    return Affine(a=dst_width / src_width, e=dst_height / src_height)


def hflip_step(width: float) -> Affine:
    """Return the step of a horizontal flip of an image ``width`` pixels wide.

    Args:
        width: Image width.

    Returns:
        ``x' = width - x``.
    """
    return Affine(a=-1.0, c=float(width))


def vflip_step(height: float) -> Affine:
    """Return the step of a vertical flip of an image ``height`` pixels high.

    Args:
        height: Image height.

    Returns:
        ``y' = height - y``.
    """
    return Affine(e=-1.0, f=float(height))


@dataclass(frozen=True)
class LetterboxLayout:
    """Where a letterboxed image sits inside its destination canvas.

    Attributes:
        scaled_width: Width of the resized image (rounded half up).
        scaled_height: Height of the resized image (rounded half up).
        left: Padding on the left (the smaller half of the horizontal padding).
        top: Padding on top (the smaller half of the vertical padding).
        steps: The resize step then the pad step.
    """

    scaled_width: int
    scaled_height: int
    left: int
    top: int
    steps: tuple[Affine, Affine]


def letterbox_layout(src_width: int, src_height: int, dst_width: int, dst_height: int) -> LetterboxLayout:
    """Lay out a letterbox: resize keeping the aspect ratio, then pad to the destination size.

    The scale is ``min(dst_width / src_width, dst_height / src_height)``; the scaled size is rounded
    half up; the padding is split with the smaller half on the left/top (floor division). The resize
    step uses the rounded size, so the image corners land exactly on the padding borders.

    Args:
        src_width: Source width.
        src_height: Source height.
        dst_width: Canvas width.
        dst_height: Canvas height.

    Returns:
        The layout and its two steps.

    Raises:
        GeometryError: If a size is not positive.
    """
    if min(src_width, src_height, dst_width, dst_height) <= 0:
        raise GeometryError(WorkflowErrorCode.INVALID_GEOMETRY, "letterbox sizes must be positive")
    if dst_width * src_height <= dst_height * src_width:
        scaled_width = dst_width
        scaled_height = min(dst_height, max(1, half_up_ratio(src_height * dst_width, src_width)))
    else:
        scaled_height = dst_height
        scaled_width = min(dst_width, max(1, half_up_ratio(src_width * dst_height, src_height)))
    left = (dst_width - scaled_width) // 2
    top = (dst_height - scaled_height) // 2
    steps = (resize_step(src_width, src_height, scaled_width, scaled_height), pad_step(left, top))
    return LetterboxLayout(scaled_width, scaled_height, left, top, steps)


@dataclass(frozen=True)
class Box:
    """An axis-aligned half-open box ``[x0, x1) x [y0, y1)``.

    Attributes:
        x0: Left edge (inclusive).
        y0: Top edge (inclusive).
        x1: Right edge (exclusive).
        y1: Bottom edge (exclusive).
    """

    x0: float
    y0: float
    x1: float
    y1: float

    def __post_init__(self) -> None:
        """Store every edge as a float (``-0.0`` becomes ``0.0``) and check the box.

        Raises:
            GeometryError: If an edge is not finite or the box is inverted.
        """
        for name, value in zip(BOX_FIELDS, self.as_tuple(), strict=True):
            object.__setattr__(self, name, canonical_float(value))
        require_finite(self.as_tuple(), "box")
        if self.x1 < self.x0 or self.y1 < self.y0:
            raise GeometryError(WorkflowErrorCode.INVALID_GEOMETRY, f"inverted box {self.as_tuple()}")

    @classmethod
    def from_sequence(cls, values: Sequence[float]) -> "Box":
        """Build a box from ``(x0, y0, x1, y1)``.

        Args:
            values: The four edges.

        Returns:
            The box.

        Raises:
            GeometryError: If there are not exactly four numbers.
        """
        if len(values) != 4:
            raise GeometryError(WorkflowErrorCode.INVALID_GEOMETRY, f"a box needs 4 numbers: {values}")
        x0, y0, x1, y1 = (float(value) for value in values)
        return cls(x0, y0, x1, y1)

    def as_tuple(self) -> tuple[float, float, float, float]:
        """Return the edges.

        Returns:
            ``(x0, y0, x1, y1)``.
        """
        return (self.x0, self.y0, self.x1, self.y1)

    @property
    def width(self) -> float:
        """Return the width.

        Returns:
            ``x1 - x0``.
        """
        return self.x1 - self.x0

    @property
    def height(self) -> float:
        """Return the height.

        Returns:
            ``y1 - y0``.
        """
        return self.y1 - self.y0

    @property
    def area(self) -> float:
        """Return the area.

        Returns:
            ``width * height``.
        """
        return self.width * self.height

    def corners(self) -> tuple[Point, Point, Point, Point]:
        """Return the four corners clockwise from the top-left.

        Returns:
            Top-left, top-right, bottom-right, bottom-left.
        """
        return ((self.x0, self.y0), (self.x1, self.y0), (self.x1, self.y1), (self.x0, self.y1))

    def intersection(self, other: "Box") -> "Box | None":
        """Return the overlap of two boxes.

        Args:
            other: The other box.

        Returns:
            The overlap, or ``None`` when it has no area.
        """
        x0, y0 = max(self.x0, other.x0), max(self.y0, other.y0)
        x1, y1 = min(self.x1, other.x1), min(self.y1, other.y1)
        if x1 <= x0 or y1 <= y0:
            return None
        return Box(x0, y0, x1, y1)

    def iou(self, other: "Box") -> float:
        """Return the intersection over union of two boxes.

        Args:
            other: The other box.

        Returns:
            A number in ``[0, 1]``; ``0`` when they do not overlap.
        """
        overlap = self.intersection(other)
        if overlap is None:
            return 0.0
        return overlap.area / (self.area + other.area - overlap.area)

    def intersection_over_smaller(self, other: "Box") -> float:
        """Return the overlap area divided by the area of the smaller box.

        Used when one box is a piece of an object cut by a tile: the piece lies inside the whole box,
        so its IoU is low although both are the same object.

        Args:
            other: The other box.

        Returns:
            A number in ``[0, 1]``; ``0`` when they do not overlap.
        """
        overlap = self.intersection(other)
        if overlap is None:
            return 0.0
        return overlap.area / min(self.area, other.area)

    def clip(self, width: float, height: float) -> "Box | None":
        """Clip the box to an image ``[0, width] x [0, height]``.

        Args:
            width: Image width.
            height: Image height.

        Returns:
            The clipped box, or ``None`` when nothing with area is left.
        """
        return self.intersection(Box(0.0, 0.0, float(width), float(height)))

    def pixel_bounds(self) -> tuple[int, int, int, int]:
        """Return the pixels whose centre lies inside the box, as half-open integer bounds.

        Returns:
            ``(col0, row0, col1, row1)``: columns ``col0 .. col1 - 1`` and rows ``row0 .. row1 - 1``.
        """
        return (
            math.ceil(self.x0 - 0.5),
            math.ceil(self.y0 - 0.5),
            math.ceil(self.x1 - 0.5),
            math.ceil(self.y1 - 0.5),
        )


def map_box(matrix: Affine, box: Box) -> Box:
    """Map a box and return the axis-aligned bounding box of its mapped corners.

    Args:
        matrix: Transform to apply.
        box: Box in the source frame.

    Returns:
        The box in the target frame.
    """
    points = [matrix.apply(corner) for corner in box.corners()]
    xs = [x for x, _ in points]
    ys = [y for _, y in points]
    return Box(min(xs), min(ys), max(xs), max(ys))


def map_polygon(matrix: Affine, polygon: Sequence[Point]) -> Polygon:
    """Map every vertex of a polygon (a flip reverses the winding order; it is kept as mapped).

    Args:
        matrix: Transform to apply.
        polygon: Vertices in the source frame.

    Returns:
        The vertices in the target frame.
    """
    return tuple(matrix.apply(point) for point in polygon)


def polygon_area(polygon: Sequence[Point]) -> float:
    """Return the area of a simple polygon (shoelace formula).

    Args:
        polygon: Vertices in order (either winding).

    Returns:
        The area, never negative.
    """
    count = len(polygon)
    total = sum(
        polygon[index][0] * polygon[(index + 1) % count][1]
        - polygon[(index + 1) % count][0] * polygon[index][1]
        for index in range(count)
    )
    return abs(total) / 2.0


def clip_polygon_edge(polygon: Sequence[Point], axis: int, limit: float, keep_above: bool) -> Polygon:
    """Clip a polygon against one half-plane (one step of Sutherland-Hodgman).

    Args:
        polygon: Vertices to clip.
        axis: ``0`` to clip on ``x``, ``1`` on ``y``.
        limit: Coordinate of the clipping line.
        keep_above: Keep the side ``>= limit`` when ``True``, ``<= limit`` otherwise.

    Returns:
        The clipped vertices.
    """
    kept: list[Point] = []
    other = 1 - axis
    for index, current in enumerate(polygon):
        previous = polygon[index - 1]
        current_in = current[axis] >= limit if keep_above else current[axis] <= limit
        previous_in = previous[axis] >= limit if keep_above else previous[axis] <= limit
        if current_in != previous_in:
            ratio = (limit - previous[axis]) / (current[axis] - previous[axis])
            crossing = previous[other] + ratio * (current[other] - previous[other])
            kept.append((limit, crossing) if axis == 0 else (crossing, limit))
        if current_in:
            kept.append(current)
    return tuple(kept)


def clip_polygon(polygon: Sequence[Point], bounds: Box) -> Polygon:
    """Clip a polygon to a box (Sutherland-Hodgman; the box is convex).

    Args:
        polygon: Vertices to clip.
        bounds: Region to keep, e.g. ``Box(0, 0, width, height)`` for an image or a tile.

    Returns:
        The clipped vertices, or an empty tuple when nothing with area is left.
    """
    clipped: Polygon = tuple(polygon)
    sides = ((0, bounds.x0, True), (0, bounds.x1, False), (1, bounds.y0, True), (1, bounds.y1, False))
    for axis, limit, keep_above in sides:
        if len(clipped) < 3:
            break
        clipped = clip_polygon_edge(clipped, axis, limit, keep_above)
    return clipped if len(clipped) >= 3 and polygon_area(clipped) > 0 else ()


@dataclass(frozen=True)
class TransformChain:
    """The steps from the original image to the frame a geometric payload is expressed in.

    Attributes:
        steps: Affine steps in application order, from the original image onwards.
    """

    steps: tuple[Affine, ...] = ()

    @classmethod
    def from_json(cls, data: Sequence[Sequence[float]]) -> "TransformChain":
        """Build a chain from a list of six-number lists.

        Args:
            data: One ``[a, b, c, d, e, f]`` list per step.

        Returns:
            The chain.
        """
        return cls(tuple(Affine.from_sequence(step) for step in data))

    def to_json(self) -> list[list[float]]:
        """Return the chain as a list of six-number lists.

        Returns:
            One ``[a, b, c, d, e, f]`` list per step.
        """
        return [list(step.as_tuple()) for step in self.steps]

    def then(self, *steps: Affine) -> "TransformChain":
        """Append steps after the current frame.

        Args:
            *steps: Steps applied after this chain.

        Returns:
            The longer chain.
        """
        return TransformChain(self.steps + steps)

    def extend(self, other: "TransformChain") -> "TransformChain":
        """Append a chain whose first frame is this chain's last frame.

        Args:
            other: Chain applied after this one.

        Returns:
            The concatenated chain.
        """
        return TransformChain(self.steps + other.steps)

    @property
    def is_identity(self) -> bool:
        """Tell whether the chain maps every point to itself.

        Returns:
            ``True`` for an empty chain or one that composes to the identity.
        """
        return self.forward().is_close(IDENTITY)

    def forward(self) -> Affine:
        """Compose the steps into one matrix from the original image to the current frame.

        Returns:
            The composed matrix.
        """
        composed = IDENTITY
        for step in self.steps:
            composed = composed.then(step)
        return composed

    def to_original(self) -> Affine:
        """Return the matrix from the current frame back to the original image.

        Returns:
            The inverse of :meth:`forward`.

        Raises:
            GeometryError: If a step is singular.
        """
        return self.forward().inverse()

    def point_to_original(self, point: Point) -> Point:
        """Map a point of the current frame to the original image.

        Args:
            point: Point in the current frame.

        Returns:
            Point in the original image (not clipped).
        """
        return self.to_original().apply(point)

    def box_to_original(self, box: Box, clip_to: tuple[float, float] | None = None) -> Box | None:
        """Map a box of the current frame to the original image.

        Args:
            box: Box in the current frame.
            clip_to: Original ``(width, height)`` to clip to, or ``None`` to keep the full box.

        Returns:
            The mapped box; ``None`` when clipping leaves no area.
        """
        mapped = map_box(self.to_original(), box)
        return mapped if clip_to is None else mapped.clip(*clip_to)

    def box_from_original(self, box: Box) -> Box:
        """Map a box of the original image into the current frame.

        Args:
            box: Box in the original image.

        Returns:
            The box in the current frame (not clipped).
        """
        return map_box(self.forward(), box)

    def polygon_to_original(
        self, polygon: Sequence[Point], clip_to: tuple[float, float] | None = None
    ) -> Polygon:
        """Map a polygon of the current frame to the original image.

        Args:
            polygon: Vertices in the current frame.
            clip_to: Original ``(width, height)`` to clip to, or ``None`` to keep every vertex.

        Returns:
            The mapped vertices; empty when clipping leaves nothing with area.
        """
        mapped = map_polygon(self.to_original(), polygon)
        if clip_to is None:
            return mapped
        return clip_polygon(mapped, Box(0.0, 0.0, float(clip_to[0]), float(clip_to[1])))


IDENTITY_CHAIN = TransformChain()


def tile_starts(size: int, tile: int, overlap_ratio: float) -> tuple[int, ...]:
    """Return the start offsets of tiles along one axis.

    Tiles advance by ``step = max(1, round_half_up(tile * (1 - overlap_ratio)))`` from ``0`` while
    they end strictly before ``size``; the last tile is then moved back so it ends on the far edge
    (``size - tile``): every tile is whole and none sticks out. An axis not longer than a tile has
    one tile at ``0``, as long as the image (see :func:`tile_grid`).

    Args:
        size: Image size along the axis.
        tile: Tile size along the axis.
        overlap_ratio: Share of a tile the next one covers again, in ``[0, 1)``.

    Returns:
        Increasing start offsets.

    Raises:
        GeometryError: If a size is not positive or the ratio is out of range.
    """
    if size <= 0 or tile <= 0 or not 0.0 <= overlap_ratio < 1.0:
        raise GeometryError(
            WorkflowErrorCode.INVALID_GEOMETRY,
            f"invalid tiling: size={size}, tile={tile}, overlap_ratio={overlap_ratio}",
        )
    if size <= tile:
        return (0,)
    step = max(
        1,
        math.floor(
            tile * (1 - Fraction(overlap_ratio).limit_denominator(OVERLAP_DENOMINATOR)) + Fraction(1, 2)
        ),
    )
    return (*range(0, size - tile, step), size - tile)


def tile_grid(
    width: int, height: int, tile_width: int, tile_height: int, overlap_ratio: float
) -> tuple[Box, ...]:
    """Return the tiles covering an image, row by row (SAHI-style slicing).

    Args:
        width: Image width.
        height: Image height.
        tile_width: Tile width.
        tile_height: Tile height.
        overlap_ratio: Share of a tile the next one covers again, on both axes, in ``[0, 1)``.

    Returns:
        Integer-edged tile boxes in original coordinates; a tile is never larger than the image.

    Raises:
        GeometryError: If the slicing is invalid or yields more than :data:`MAX_TILES` tiles.
    """
    columns = tile_starts(width, tile_width, overlap_ratio)
    rows = tile_starts(height, tile_height, overlap_ratio)
    if len(columns) * len(rows) > MAX_TILES:
        raise GeometryError(
            WorkflowErrorCode.INVALID_GEOMETRY,
            f"{len(columns) * len(rows)} tiles exceed the limit of {MAX_TILES}",
        )
    return tuple(
        Box(float(x), float(y), float(min(x + tile_width, width)), float(min(y + tile_height, height)))
        for y in rows
        for x in columns
    )


def cut_sides(
    box: Box, tile: Box, width: float, height: float, edge: float = CUT_EDGE_PIXELS
) -> tuple[bool, bool, bool, bool]:
    """Tell which sides of its tile, lying inside the image, a box touches.

    Args:
        box: Detection box in original coordinates.
        tile: Tile the box was found in, in original coordinates.
        width: Original image width.
        height: Original image height.
        edge: Distance in pixels within which a box touches a side.

    Returns:
        ``(left, top, right, bottom)``; a side on the image border is never cut.
    """
    return (
        tile.x0 > 0 and box.x0 <= tile.x0 + edge,
        tile.y0 > 0 and box.y0 <= tile.y0 + edge,
        tile.x1 < width and box.x1 >= tile.x1 - edge,
        tile.y1 < height and box.y1 >= tile.y1 - edge,
    )


def is_cut_by_tile(box: Box, tile: Box, width: float, height: float, edge: float = CUT_EDGE_PIXELS) -> bool:
    """Tell whether a box touches a side of its tile that lies inside the image.

    Such a box is probably a piece of an object the tile cut; a side on the image border cuts
    nothing. Stitching prefers whole boxes and compares pieces by
    :meth:`Box.intersection_over_smaller`.

    Args:
        box: Detection box in original coordinates.
        tile: Tile the box was found in, in original coordinates.
        width: Original image width.
        height: Original image height.
        edge: Distance in pixels within which a box touches a side.

    Returns:
        ``True`` when the box lies within ``edge`` of an inner side of the tile.
    """
    return any(cut_sides(box, tile, width, height, edge))
