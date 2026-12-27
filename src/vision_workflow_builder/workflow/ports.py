"""Port kinds and the typed values that flow along workflow edges (docs/design/02-workflow-engine.md §2).

Every value is an immutable pydantic model with a ``kind`` discriminator and a ``skipped_by`` marker.
Each kind has a typed **empty value** (all defaults) that a false gate sends down a skipped branch,
marked with the id of the gate that skipped it. Geometric payloads carry a transform chain from the
original image to the frame their coordinates are expressed in.
"""

from collections.abc import Callable, Mapping, Sequence
from enum import StrEnum
from types import MappingProxyType
from typing import Annotated, Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    JsonValue,
    PlainSerializer,
    PlainValidator,
    RootModel,
    TypeAdapter,
    WithJsonSchema,
    field_validator,
    model_validator,
)

from vision_workflow_builder.workflow.freezing import freeze, thaw
from vision_workflow_builder.workflow.geometry import IDENTITY_CHAIN, Box, GeometryError, TransformChain
from vision_workflow_builder.workflow.hashing import hash_json


class PortKind(StrEnum):
    """Kind of payload a port carries; two ports connect when kinds match or an adapter exists."""

    IMAGE = "image"
    TILES = "tiles"
    CROPS = "crops"
    DETECTIONS = "detections"
    INSTANCES = "instances"
    SEMANTIC_MASK = "semantic_mask"
    CLASSIFICATIONS = "classifications"
    SCALARS = "scalars"
    BOOLEAN = "boolean"
    REPORT = "report"


MAX_MASK_PIXELS = 1 << 30
"""Largest mask accepted, in pixels (32768 x 32768)."""

CLASS_KINDS = frozenset(
    {PortKind.DETECTIONS, PortKind.INSTANCES, PortKind.SEMANTIC_MASK, PortKind.CLASSIFICATIONS}
)
"""Kinds whose payload refers to classes of a class set."""


def parse_chain(value: object) -> TransformChain:
    """Accept a transform chain or its JSON form (a list of six-number lists).

    Args:
        value: Chain or JSON list.

    Returns:
        The chain.

    Raises:
        ValueError: If the value is not a valid chain.
    """
    if isinstance(value, TransformChain):
        return value
    if not isinstance(value, list | tuple):
        raise ValueError(f"a transform chain is a list of 6-number lists, got {type(value).__name__}")
    try:
        return TransformChain.from_json(value)
    except (GeometryError, TypeError) as error:
        raise ValueError(str(error)) from error


def parse_box(value: object) -> Box:
    """Accept a box or its JSON form ``[x0, y0, x1, y1]``.

    Args:
        value: Box or JSON list.

    Returns:
        The box.

    Raises:
        ValueError: If the value is not a valid box.
    """
    if isinstance(value, Box):
        return value
    if not isinstance(value, list | tuple):
        raise ValueError(f"a box is a list of 4 numbers, got {type(value).__name__}")
    try:
        return Box.from_sequence(value)
    except (GeometryError, TypeError) as error:
        raise ValueError(str(error)) from error


def chain_to_json(chain: TransformChain) -> list[list[float]]:
    """Serialise a transform chain.

    Args:
        chain: Chain to serialise.

    Returns:
        One ``[a, b, c, d, e, f]`` list per step.
    """
    return chain.to_json()


def box_to_json(box: Box) -> list[float]:
    """Serialise a box.

    Args:
        box: Box to serialise.

    Returns:
        ``[x0, y0, x1, y1]``.
    """
    return list(box.as_tuple())


ChainField = Annotated[
    TransformChain,
    PlainValidator(parse_chain),
    PlainSerializer(chain_to_json),
    WithJsonSchema({"type": "array", "items": {"type": "array", "items": {"type": "number"}}}),
]
BoxField = Annotated[
    Box,
    PlainValidator(parse_box),
    PlainSerializer(box_to_json),
    WithJsonSchema({"type": "array", "items": {"type": "number"}, "minItems": 4, "maxItems": 4}),
]
Score = Annotated[float, Field(ge=0.0, le=1.0, allow_inf_nan=False)]

JSON_OBJECT_ADAPTER: TypeAdapter[dict[str, JsonValue]] = TypeAdapter(dict[str, JsonValue])
SCALARS_ADAPTER: TypeAdapter[dict[str, float]] = TypeAdapter(
    dict[str, Annotated[float, Field(allow_inf_nan=False)]]
)


def parse_frozen_object(value: object) -> Mapping[str, JsonValue]:
    """Validate a JSON object and freeze it (a read-only view over a private deep copy).

    Args:
        value: A mapping with string keys and JSON values.

    Returns:
        The frozen object; arrays inside it are tuples.
    """
    return freeze(JSON_OBJECT_ADAPTER.validate_python(value))  # type: ignore[no-any-return]


def parse_frozen_scalars(value: object) -> Mapping[str, float]:
    """Validate named finite numbers and freeze them.

    Args:
        value: A mapping from names to finite numbers.

    Returns:
        The read-only mapping.
    """
    return freeze(SCALARS_ADAPTER.validate_python(value))  # type: ignore[no-any-return]


def thaw_object(value: Mapping[str, object]) -> dict[str, object]:
    """Serialise a frozen object to plain dicts and lists.

    Args:
        value: Frozen object.

    Returns:
        A new plain dict that shares nothing with the frozen value.
    """
    return thaw(value)  # type: ignore[no-any-return]


FrozenObject = Annotated[
    Mapping[str, JsonValue],
    PlainValidator(parse_frozen_object),
    PlainSerializer(thaw_object),
    WithJsonSchema({"type": "object", "additionalProperties": True}),
]
"""A JSON object that cannot change after validation (read-only mapping, arrays as tuples)."""
FrozenScalars = Annotated[
    Mapping[str, float],
    PlainValidator(parse_frozen_scalars),
    PlainSerializer(thaw_object),
    WithJsonSchema({"type": "object", "additionalProperties": {"type": "number"}}),
]
"""Named finite numbers that cannot change after validation."""


class FrozenModel(BaseModel):
    """Base of the immutable models of the engine: unknown fields are refused."""

    model_config = ConfigDict(frozen=True, extra="forbid")


class ImageRef(FrozenModel):
    """A stored image: content hash and size.

    Attributes:
        content_hash: SHA-256 of the image bytes (the blob store key).
        width: Width in pixels.
        height: Height in pixels.
    """

    content_hash: str = Field(min_length=1)
    width: int = Field(gt=0)
    height: int = Field(gt=0)


class SubImage(FrozenModel):
    """A tile or crop of a parent image, with the chain from the original image to its frame.

    Attributes:
        image: The sub-image itself.
        transform: Steps from the original image to this sub-image's frame.
        source_region_id: Region the crop was cut from (``None`` for tiles).
    """

    image: ImageRef
    transform: ChainField = IDENTITY_CHAIN
    source_region_id: str | None = None


class ClassScore(FrozenModel):
    """One class and its score.

    Attributes:
        class_id: Id of the class in the project class catalog.
        score: Confidence in ``[0, 1]``.
    """

    class_id: str
    score: Score


class Detection(FrozenModel):
    """One detected object.

    Attributes:
        box: Box in the frame given by ``transform``.
        class_id: Id of the class in the project class catalog.
        score: Confidence in ``[0, 1]``.
        region_id: Stable id of the region, used by crops and attached labels.
        track_id: Track identity in a video, if any.
        transform: Steps from the original image to the frame of ``box``.
        labels: Second-stage classes attached by Attach labels, best first (empty until then).
    """

    box: BoxField
    class_id: str
    score: Score = 1.0
    region_id: str | None = None
    track_id: int | None = None
    transform: ChainField = IDENTITY_CHAIN
    labels: tuple[ClassScore, ...] = ()

    def to_original(self, clip_to: tuple[float, float] | None = None) -> "Detection | None":
        """Re-project the detection onto the original image.

        Args:
            clip_to: Original ``(width, height)`` to clip to, or ``None`` not to clip.

        Returns:
            The detection in original coordinates with an empty chain; ``None`` when clipping
            leaves no area.
        """
        box = self.transform.box_to_original(self.box, clip_to)
        if box is None:
            return None
        return self.model_copy(update={"box": box, "transform": IDENTITY_CHAIN})


class RleMask(FrozenModel):
    """A binary mask as row-major run lengths, starting with a run of background (possibly 0).

    Attributes:
        width: Mask width in pixels.
        height: Mask height in pixels.
        counts: Alternating background/foreground run lengths that sum to ``width * height``, in
            canonical form (zero-length runs other than a leading one are merged away).
    """

    width: int = Field(ge=0)
    height: int = Field(ge=0)
    counts: tuple[Annotated[int, Field(ge=0)], ...] = ()

    @field_validator("counts")
    @classmethod
    def normalise_counts(cls, counts: tuple[int, ...]) -> tuple[int, ...]:
        """Merge zero-length runs into the canonical form that :meth:`from_rows` produces.

        A zero-length run between two runs of the same colour (or at the end) draws nothing, so
        ``(0, 3, 0, 2)`` and ``(0, 5)`` are the same mask and must hash alike. Only the leading
        background run may be zero; a mask without pixels has no runs.

        Args:
            counts: Run lengths as given.

        Returns:
            The canonical run lengths.
        """
        merged = [0]
        for index, run in enumerate(counts):
            if run == 0:
                continue
            if index % 2 == (len(merged) - 1) % 2:
                merged[-1] += run
            else:
                merged.append(run)
        return () if merged == [0] else tuple(merged)

    @model_validator(mode="after")
    def check_counts(self) -> "RleMask":
        """Check that the runs cover the mask exactly.

        Returns:
            The mask.

        Raises:
            ValueError: If the mask is larger than :data:`MAX_MASK_PIXELS` or the runs do not sum to
                ``width * height``.
        """
        if self.width * self.height > MAX_MASK_PIXELS:
            raise ValueError(f"mask of {self.width}x{self.height} exceeds {MAX_MASK_PIXELS} pixels")
        if sum(self.counts) != self.width * self.height:
            raise ValueError(f"runs sum to {sum(self.counts)}, expected {self.width * self.height}")
        return self

    @classmethod
    def from_rows(cls, rows: Sequence[Sequence[bool]]) -> "RleMask":
        """Encode a mask given as rows of booleans.

        Args:
            rows: Mask rows, all of the same length.

        Returns:
            The encoded mask.

        Raises:
            ValueError: If the rows have different lengths.
        """
        width = len(rows[0]) if rows else 0
        if any(len(row) != width for row in rows):
            raise ValueError("mask rows must all have the same length")
        counts: list[int] = [0]
        current = False
        for pixel in (bool(value) for row in rows for value in row):
            if pixel != current:
                counts.append(0)
                current = pixel
            counts[-1] += 1
        return cls(width=width, height=len(rows), counts=tuple(counts) if width * len(rows) else ())

    def to_rows(self) -> list[list[bool]]:
        """Decode the mask.

        Returns:
            Rows of booleans.
        """
        flat: list[bool] = []
        for index, run in enumerate(self.counts):
            flat.extend([index % 2 == 1] * run)
        return [flat[row * self.width : (row + 1) * self.width] for row in range(self.height)]

    @property
    def area(self) -> int:
        """Return the number of foreground pixels.

        Returns:
            The sum of the foreground runs.
        """
        return sum(self.counts[1::2])


class Instance(FrozenModel):
    """A detection with its mask, both in the frame of the detection's transform.

    Attributes:
        detection: Box, class, score and transform.
        mask: Mask over the whole frame.
    """

    detection: Detection
    mask: RleMask


class Classification(FrozenModel):
    """Top-k classes of an image or of one region.

    Attributes:
        region_id: Region classified, or ``None`` for the whole image.
        top_k: Classes in decreasing score order.
    """

    region_id: str | None = None
    top_k: tuple[ClassScore, ...] = ()


class PortValueBase(FrozenModel):
    """Common part of every port value.

    Attributes:
        kind: Kind of the value (the discriminator).
        skipped_by: Id of the gate node that skipped the branch, or ``None`` for a real value.
    """

    kind: PortKind
    skipped_by: str | None = None

    @property
    def is_skipped(self) -> bool:
        """Tell whether the value is the empty value of a skipped branch.

        Returns:
            ``True`` when ``skipped_by`` is set.
        """
        return self.skipped_by is not None

    def content_hash(self) -> str:
        """Hash the value's canonical JSON.

        Returns:
            The SHA-256 digest of the value.
        """
        return hash_json(self.model_dump(mode="json"))


class ImageValue(PortValueBase):
    """An image (the input image or a transformed one); empty when ``image`` is ``None``.

    Attributes:
        image: The image, or ``None`` for the empty value.
        transform: Steps from the original image to this image's frame.
    """

    kind: Literal[PortKind.IMAGE] = PortKind.IMAGE
    image: ImageRef | None = None
    transform: ChainField = IDENTITY_CHAIN


class TilesValue(PortValueBase):
    """Tiles of an image.

    Attributes:
        items: The tiles.
    """

    kind: Literal[PortKind.TILES] = PortKind.TILES
    items: tuple[SubImage, ...] = ()


class CropsValue(PortValueBase):
    """Crops of regions of an image.

    Attributes:
        items: The crops, each with its source region id.
    """

    kind: Literal[PortKind.CROPS] = PortKind.CROPS
    items: tuple[SubImage, ...] = ()


class DetectionsValue(PortValueBase):
    """Detected objects.

    Attributes:
        items: The detections.
    """

    kind: Literal[PortKind.DETECTIONS] = PortKind.DETECTIONS
    items: tuple[Detection, ...] = ()


class InstancesValue(PortValueBase):
    """Detected objects with masks.

    Attributes:
        items: The instances.
    """

    kind: Literal[PortKind.INSTANCES] = PortKind.INSTANCES
    items: tuple[Instance, ...] = ()


class ClassMask(FrozenModel):
    """The pixels of one class in a semantic mask.

    Attributes:
        class_id: Id of the class in the project class catalog.
        mask: Its pixels, over the whole frame of the semantic mask.
        score: Mean probability of the class over its pixels, in ``[0, 1]``.
    """

    class_id: str
    mask: RleMask
    score: Score = 1.0


class SemanticMaskValue(PortValueBase):
    """A class map, stored as one RLE mask per class present; empty when ``masks`` is empty.

    A pixel belongs to at most one class (the masks do not overlap); a pixel in no mask has no class.

    Attributes:
        masks: One mask per class present, each class at most once, all of the same size.
        transform: Steps from the original image to the frame of the masks.
    """

    kind: Literal[PortKind.SEMANTIC_MASK] = PortKind.SEMANTIC_MASK
    masks: tuple[ClassMask, ...] = ()
    transform: ChainField = IDENTITY_CHAIN

    @model_validator(mode="after")
    def check_masks(self) -> "SemanticMaskValue":
        """Check that the masks share one size and name each class once.

        Returns:
            The value.

        Raises:
            ValueError: If two masks differ in size or name the same class.
        """
        if len({(entry.mask.width, entry.mask.height) for entry in self.masks}) > 1:
            raise ValueError("the masks of a semantic mask must all have the same size")
        if len({entry.class_id for entry in self.masks}) != len(self.masks):
            raise ValueError("a semantic mask names each class at most once")
        return self


class ClassificationsValue(PortValueBase):
    """Classifications per image or per region.

    Attributes:
        items: The classifications.
    """

    kind: Literal[PortKind.CLASSIFICATIONS] = PortKind.CLASSIFICATIONS
    items: tuple[Classification, ...] = ()


class ScalarsValue(PortValueBase):
    """Named numbers (counts, areas).

    Attributes:
        values: Numbers by name.
    """

    kind: Literal[PortKind.SCALARS] = PortKind.SCALARS
    values: FrozenScalars = Field(default_factory=lambda: MappingProxyType({}))


class BooleanValue(PortValueBase):
    """A gate signal; the empty value is ``False``.

    Attributes:
        value: Whether the gated branch runs.
    """

    kind: Literal[PortKind.BOOLEAN] = PortKind.BOOLEAN
    value: bool = False


class ReportSkip(FrozenModel):
    """An input of the Output block that arrived as the empty value of a gate-skipped branch.

    Attributes:
        input: Name of the input port of the Output block.
        gate: Id of the gate node that skipped the branch.
    """

    input: str
    gate: str


class ReportValue(PortValueBase):
    """Rows of the final report.

    Attributes:
        rows: One JSON object per row.
        image: The full original image the rows refer to (``None`` for generic reports).
        skipped: Inputs that were skipped by a gate ("skipped by <gate>").
    """

    kind: Literal[PortKind.REPORT] = PortKind.REPORT
    rows: tuple[FrozenObject, ...] = ()
    image: ImageRef | None = None
    skipped: tuple[ReportSkip, ...] = ()


PortValue = Annotated[
    ImageValue
    | TilesValue
    | CropsValue
    | DetectionsValue
    | InstancesValue
    | SemanticMaskValue
    | ClassificationsValue
    | ScalarsValue
    | BooleanValue
    | ReportValue,
    Field(discriminator="kind"),
]


class AnyPortValue(RootModel[PortValue]):
    """Wrapper that validates a port value of any kind from its ``kind`` discriminator."""


VALUE_CLASSES: dict[PortKind, type[PortValueBase]] = {
    PortKind.IMAGE: ImageValue,
    PortKind.TILES: TilesValue,
    PortKind.CROPS: CropsValue,
    PortKind.DETECTIONS: DetectionsValue,
    PortKind.INSTANCES: InstancesValue,
    PortKind.SEMANTIC_MASK: SemanticMaskValue,
    PortKind.CLASSIFICATIONS: ClassificationsValue,
    PortKind.SCALARS: ScalarsValue,
    PortKind.BOOLEAN: BooleanValue,
    PortKind.REPORT: ReportValue,
}


def empty_value(kind: PortKind, skipped_by: str | None = None) -> PortValueBase:
    """Return the typed empty value of a kind.

    Args:
        kind: Kind of the value.
        skipped_by: Id of the gate that skipped the branch, if any.

    Returns:
        A value of the kind with every field at its empty default.
    """
    return VALUE_CLASSES[kind].model_validate({"kind": kind, "skipped_by": skipped_by})


def parse_port_value(data: object) -> PortValueBase:
    """Validate a port value from its JSON form.

    Args:
        data: Decoded JSON with a ``kind`` field.

    Returns:
        The typed value.
    """
    return AnyPortValue.model_validate(data).root


MERGEABLE_KINDS = frozenset(
    {PortKind.TILES, PortKind.CROPS, PortKind.DETECTIONS, PortKind.INSTANCES, PortKind.CLASSIFICATIONS}
)
"""Kinds whose value is a list of ``items``; an input of such a kind may take several edges."""


def merge_values(values: Sequence[PortValueBase]) -> PortValueBase:
    """Join the values of several edges that feed one input into a single value.

    The items are concatenated in the order of ``values``. The result is skipped (marked with the
    first gate) only when every value is skipped, so a block with a multi-edge input still sees the
    branches that did run.

    Args:
        values: One or more values of the same mergeable kind, in the order of their edges.

    Returns:
        The only value when there is one, otherwise a new value with every item.

    Raises:
        TypeError: If the kind cannot be merged or the kinds differ.
    """
    first = values[0]
    if len(values) == 1:
        return first
    if first.kind not in MERGEABLE_KINDS or any(value.kind != first.kind for value in values):
        raise TypeError(f"cannot merge values of kinds {sorted({value.kind for value in values})}")
    items = tuple(item for value in values for item in getattr(value, "items"))  # noqa: B009
    live = [value for value in values if not value.is_skipped]
    skipped_by = None if live else first.skipped_by
    return first.model_copy(update={"items": items, "skipped_by": skipped_by})


def instances_to_detections(value: PortValueBase) -> PortValueBase:
    """Adapt instances to detections by dropping the masks.

    Args:
        value: An ``instances`` value.

    Returns:
        The ``detections`` value, keeping ``skipped_by``.

    Raises:
        TypeError: If the value is not an ``instances`` value.
    """
    if not isinstance(value, InstancesValue):
        raise TypeError(f"expected instances, got {value.kind}")
    return DetectionsValue(
        items=tuple(instance.detection for instance in value.items), skipped_by=value.skipped_by
    )


ADAPTERS: dict[tuple[PortKind, PortKind], Callable[[PortValueBase], PortValueBase]] = {
    (PortKind.INSTANCES, PortKind.DETECTIONS): instances_to_detections,
}
"""Conversions applied on an edge whose source kind differs from its target kind."""


def can_connect(source: PortKind, target: PortKind) -> bool:
    """Tell whether an output of one kind can feed an input of another.

    Args:
        source: Kind of the output port.
        target: Kind of the input port.

    Returns:
        ``True`` when the kinds match or an adapter exists.
    """
    return source == target or (source, target) in ADAPTERS


def adapt(value: PortValueBase, target: PortKind) -> PortValueBase:
    """Convert a value to the kind an input expects.

    Args:
        value: Value produced by the source port.
        target: Kind of the input port.

    Returns:
        The value itself when kinds match, otherwise the adapted value.

    Raises:
        TypeError: If no adapter exists.
    """
    if value.kind == target:
        return value
    adapter = ADAPTERS.get((value.kind, target))
    if adapter is None:
        raise TypeError(f"no adapter from {value.kind} to {target}")
    return adapter(value)
