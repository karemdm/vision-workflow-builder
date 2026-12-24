"""Pure fake blocks for workflow engine tests: deterministic, model-free stand-ins for the catalog."""

from collections.abc import Mapping

from pydantic import BaseModel, ConfigDict, Field

from vision_workflow_builder.workflow.blocks import builtin_registry
from vision_workflow_builder.workflow.classes import ClassCatalog, ProjectClass
from vision_workflow_builder.workflow.errors import ValidationIssue, WorkflowError, WorkflowErrorCode
from vision_workflow_builder.workflow.geometry import Box, crop_step, tile_grid
from vision_workflow_builder.workflow.graph import Edge, Endpoint, Node, Workflow
from vision_workflow_builder.workflow.ports import (
    BooleanValue,
    Classification,
    ClassificationsValue,
    ClassScore,
    CropsValue,
    Detection,
    DetectionsValue,
    ImageRef,
    ImageValue,
    Instance,
    InstancesValue,
    PortKind,
    PortValueBase,
    ReportValue,
    RleMask,
    SubImage,
    TilesValue,
)
from vision_workflow_builder.workflow.registry import BlockRegistry
from vision_workflow_builder.workflow.spec import (
    BlockCategory,
    BlockContext,
    BlockRef,
    BlockSpec,
    BlockType,
    PortSpec,
    SkipPolicy,
)

Values = Mapping[str, PortValueBase]


class NoParams(BaseModel):
    """Parameters of a block without parameters."""

    model_config = ConfigDict(extra="forbid")


class SliceParams(BaseModel):
    """Parameters of the fake slice block."""

    model_config = ConfigDict(extra="forbid")
    tile_size: int = Field(default=640, gt=0)
    overlap: float = Field(default=0.2, ge=0.0, lt=1.0)


class DetectParams(BaseModel):
    """Parameters of the fake detector: one box per frame, at a fixed place."""

    model_config = ConfigDict(extra="forbid")
    box: tuple[float, float, float, float] = (10.0, 10.0, 50.0, 30.0)
    score: float = 0.9


class ClassesParams(BaseModel):
    """Parameters that name classes (filter and condition)."""

    model_config = ConfigDict(extra="forbid")
    classes: tuple[str, ...] = ()
    min_count: int = Field(default=1, ge=1)


class ExplodeParams(BaseModel):
    """Parameters of the failing block."""

    model_config = ConfigDict(extra="forbid")
    coded: bool = False


class ImageInput(BlockType[NoParams]):
    """Input block: the caller supplies the image."""

    spec = BlockSpec(
        BlockRef("image_input", 1),
        BlockCategory.INPUT,
        NoParams,
        outputs=(PortSpec("image", PortKind.IMAGE),),
    )

    def run(self, inputs: Values, params: NoParams, context: BlockContext) -> Values:
        """Never called: input values come from the caller."""
        raise AssertionError("input blocks are not run")


class Slice(BlockType[SliceParams]):
    """Cuts the image into square tiles."""

    spec = BlockSpec(
        BlockRef("slice", 1),
        BlockCategory.PREPROCESS,
        SliceParams,
        inputs=(PortSpec("image", PortKind.IMAGE),),
        outputs=(PortSpec("tiles", PortKind.TILES),),
    )

    def run(self, inputs: Values, params: SliceParams, context: BlockContext) -> Values:
        """Tile the image."""
        image = inputs["image"]
        assert isinstance(image, ImageValue) and image.image is not None
        ref = image.image
        tiles = tile_grid(ref.width, ref.height, params.tile_size, params.tile_size, params.overlap)
        items = tuple(
            SubImage(
                image=ImageRef(
                    content_hash=f"{ref.content_hash}:{int(tile.x0)},{int(tile.y0)}",
                    width=int(tile.width),
                    height=int(tile.height),
                ),
                transform=image.transform.then(crop_step(tile.x0, tile.y0)),
            )
            for tile in tiles
        )
        return {"tiles": TilesValue(items=items)}


class FakeDetect(BlockType[DetectParams]):
    """Model slot: one detection of its first class per tile."""

    spec = BlockSpec(
        BlockRef("fake_detect", 1),
        BlockCategory.MODEL,
        DetectParams,
        inputs=(PortSpec("tiles", PortKind.TILES),),
        outputs=(PortSpec("detections", PortKind.DETECTIONS),),
        class_slot=True,
    )

    def run(self, inputs: Values, params: DetectParams, context: BlockContext) -> Values:
        """Detect one box per tile."""
        tiles = inputs["tiles"]
        assert isinstance(tiles, TilesValue)
        class_id = sorted(context.class_set)[0]
        items = tuple(
            Detection(
                box=Box(*params.box),
                class_id=class_id,
                score=params.score,
                region_id=f"{context.node_id}-{index}",
                transform=tile.transform,
            )
            for index, tile in enumerate(tiles.items)
        )
        return {"detections": DetectionsValue(items=items)}


class FakeSegment(BlockType[NoParams]):
    """Model slot: one instance covering the top-left 2x2 pixels of the image."""

    spec = BlockSpec(
        BlockRef("fake_segment", 1),
        BlockCategory.MODEL,
        NoParams,
        inputs=(PortSpec("image", PortKind.IMAGE),),
        outputs=(PortSpec("instances", PortKind.INSTANCES),),
        class_slot=True,
    )

    def run(self, inputs: Values, params: NoParams, context: BlockContext) -> Values:
        """Segment one object."""
        mask = RleMask.from_rows([[True, True, False], [True, True, False]])
        detection = Detection(box=Box(0, 0, 2, 2), class_id=sorted(context.class_set)[0], region_id="s0")
        return {"instances": InstancesValue(items=(Instance(detection=detection, mask=mask),))}


class Stitch(BlockType[NoParams]):
    """Takes tile detections back to the original image (skipped input passes through)."""

    spec = BlockSpec(
        BlockRef("stitch", 1),
        BlockCategory.REGIONS,
        NoParams,
        inputs=(PortSpec("detections", PortKind.DETECTIONS),),
        outputs=(PortSpec("detections", PortKind.DETECTIONS),),
        skip_policy=SkipPolicy.RUN,
    )

    def run(self, inputs: Values, params: NoParams, context: BlockContext) -> Values:
        """Re-project every detection."""
        found = inputs["detections"]
        assert isinstance(found, DetectionsValue)
        if found.is_skipped:
            return {"detections": found}
        mapped = (detection.to_original() for detection in found.items)
        return {"detections": DetectionsValue(items=tuple(item for item in mapped if item is not None))}


class ClassFilter(BlockType[ClassesParams]):
    """Keeps the detections of the chosen classes."""

    spec = BlockSpec(
        BlockRef("class_filter", 1),
        BlockCategory.LOGIC,
        ClassesParams,
        inputs=(PortSpec("detections", PortKind.DETECTIONS),),
        outputs=(PortSpec("detections", PortKind.DETECTIONS),),
    )

    def referenced_classes(self, params: ClassesParams) -> frozenset[str]:
        """Return the kept classes."""
        return frozenset(params.classes)

    def output_classes(self, params: ClassesParams, context: BlockContext) -> frozenset[str]:
        """Return the kept classes that reach the filter."""
        return context.input_classes & frozenset(params.classes)

    def validate(self, params: ClassesParams, context: BlockContext) -> list[ValidationIssue]:
        """Refuse an empty selection."""
        if params.classes:
            return []
        return [ValidationIssue(WorkflowErrorCode.BLOCK_RULE, "choose at least one class", port="detections")]

    def run(self, inputs: Values, params: ClassesParams, context: BlockContext) -> Values:
        """Filter detections."""
        found = inputs["detections"]
        assert isinstance(found, DetectionsValue)
        kept = tuple(item for item in found.items if item.class_id in params.classes)
        return {"detections": DetectionsValue(items=kept)}


class Condition(BlockType[ClassesParams]):
    """Gate: true when at least ``min_count`` detections of the classes are present."""

    spec = BlockSpec(
        BlockRef("condition", 1),
        BlockCategory.LOGIC,
        ClassesParams,
        inputs=(PortSpec("detections", PortKind.DETECTIONS),),
        outputs=(PortSpec("signal", PortKind.BOOLEAN),),
    )

    def referenced_classes(self, params: ClassesParams) -> frozenset[str]:
        """Return the classes looked for."""
        return frozenset(params.classes)

    def run(self, inputs: Values, params: ClassesParams, context: BlockContext) -> Values:
        """Count matching detections."""
        found = inputs["detections"]
        assert isinstance(found, DetectionsValue)
        count = sum(1 for item in found.items if item.class_id in params.classes)
        return {"signal": BooleanValue(value=count >= params.min_count)}


class Crop(BlockType[NoParams]):
    """Cuts one crop per detection."""

    spec = BlockSpec(
        BlockRef("crop", 1),
        BlockCategory.REGIONS,
        NoParams,
        inputs=(PortSpec("image", PortKind.IMAGE), PortSpec("detections", PortKind.DETECTIONS)),
        outputs=(PortSpec("crops", PortKind.CROPS),),
    )

    def run(self, inputs: Values, params: NoParams, context: BlockContext) -> Values:
        """Crop each detection."""
        image, found = inputs["image"], inputs["detections"]
        assert isinstance(image, ImageValue) and isinstance(found, DetectionsValue)
        items = tuple(
            SubImage(
                image=ImageRef(
                    content_hash=f"crop:{item.region_id}",
                    width=max(1, int(item.box.width)),
                    height=max(1, int(item.box.height)),
                ),
                transform=image.transform.then(crop_step(item.box.x0, item.box.y0)),
                source_region_id=item.region_id,
            )
            for item in found.items
        )
        return {"crops": CropsValue(items=items)}


class FakeClassify(BlockType[NoParams]):
    """Model slot: classifies every crop as its first class."""

    spec = BlockSpec(
        BlockRef("fake_classify", 1),
        BlockCategory.MODEL,
        NoParams,
        inputs=(PortSpec("crops", PortKind.CROPS),),
        outputs=(PortSpec("classifications", PortKind.CLASSIFICATIONS),),
        class_slot=True,
    )

    def run(self, inputs: Values, params: NoParams, context: BlockContext) -> Values:
        """Classify crops."""
        crops = inputs["crops"]
        assert isinstance(crops, CropsValue)
        best = ClassScore(class_id=sorted(context.class_set)[0], score=0.8)
        items = tuple(Classification(region_id=crop.source_region_id, top_k=(best,)) for crop in crops.items)
        return {"classifications": ClassificationsValue(items=items)}


class Report(BlockType[NoParams]):
    """Output: one row per detection with its attached label; records skips."""

    spec = BlockSpec(
        BlockRef("report", 1),
        BlockCategory.OUTPUT,
        NoParams,
        inputs=(
            PortSpec("detections", PortKind.DETECTIONS),
            PortSpec("classifications", PortKind.CLASSIFICATIONS, required=False),
        ),
        outputs=(PortSpec("report", PortKind.REPORT),),
        skip_policy=SkipPolicy.RUN,
    )

    def run(self, inputs: Values, params: NoParams, context: BlockContext) -> Values:
        """Build the report rows."""
        skipped = [value.skipped_by for value in inputs.values() if value.skipped_by is not None]
        if skipped:
            return {"report": ReportValue(rows=({"skipped_by": skipped[0]},))}
        found = inputs["detections"]
        labels = inputs.get("classifications")
        assert isinstance(found, DetectionsValue)
        by_region = (
            {item.region_id: item.top_k[0].class_id for item in labels.items}
            if isinstance(labels, ClassificationsValue)
            else {}
        )
        rows = tuple(
            {
                "region": item.region_id,
                "class": item.class_id,
                "box": list(item.box.as_tuple()),
                "label": by_region.get(item.region_id),
            }
            for item in found.items
        )
        return {"report": ReportValue(rows=rows)}


class Explode(BlockType[ExplodeParams]):
    """Always fails, with a plain or a coded error."""

    spec = BlockSpec(
        BlockRef("explode", 1),
        BlockCategory.LOGIC,
        ExplodeParams,
        inputs=(PortSpec("image", PortKind.IMAGE),),
        outputs=(PortSpec("image", PortKind.IMAGE),),
    )

    def run(self, inputs: Values, params: ExplodeParams, context: BlockContext) -> Values:
        """Fail."""
        if params.coded:
            raise WorkflowError(WorkflowErrorCode.DEGENERATE_TRANSFORM, "coded boom", node_id=context.node_id)
        raise RuntimeError("boom")


class Liar(BlockType[NoParams]):
    """Returns a value of the wrong kind."""

    spec = BlockSpec(
        BlockRef("liar", 1),
        BlockCategory.LOGIC,
        NoParams,
        inputs=(PortSpec("image", PortKind.IMAGE),),
        outputs=(PortSpec("image", PortKind.IMAGE),),
    )

    def run(self, inputs: Values, params: NoParams, context: BlockContext) -> Values:
        """Return a boolean where an image is declared."""
        return {"image": BooleanValue(value=True)}


class Counter(BlockType[NoParams]):
    """Passes the image through and counts its runs."""

    spec = BlockSpec(
        BlockRef("counter", 1),
        BlockCategory.PREPROCESS,
        NoParams,
        inputs=(PortSpec("image", PortKind.IMAGE),),
        outputs=(PortSpec("image", PortKind.IMAGE),),
    )

    def __init__(self) -> None:
        """Start counting at zero."""
        self.runs = 0

    def run(self, inputs: Values, params: NoParams, context: BlockContext) -> Values:
        """Count and pass through."""
        self.runs += 1
        return {"image": inputs["image"]}


def make_registry() -> BlockRegistry:
    """Build a registry with every fake block."""
    return BlockRegistry(
        [
            ImageInput(),
            Slice(),
            FakeDetect(),
            FakeSegment(),
            Stitch(),
            ClassFilter(),
            Condition(),
            Crop(),
            FakeClassify(),
            Report(),
            Explode(),
            Liar(),
            Counter(),
        ]
    )


def make_catalog() -> ClassCatalog:
    """Build a catalog with vehicles, people and vehicle types."""
    return ClassCatalog(
        ProjectClass(id=class_id, name=class_id.title())
        for class_id in ("vehicle", "person", "car", "truck", "bus")
    )


def node(
    node_id: str,
    block: str,
    params: dict[str, object] | None = None,
    class_set: tuple[str, ...] | None = None,
) -> Node:
    """Build a node."""
    return Node.model_validate(
        {"id": node_id, "block": block, "params": params or {}, "class_set": class_set}
    )


def edge(edge_id: str, source: str, target: str) -> Edge:
    """Build an edge from ``"node.port"`` texts."""
    source_node, source_port = source.split(".")
    target_node, target_port = target.split(".")
    return Edge(
        id=edge_id,
        source=Endpoint(node=source_node, port=source_port),
        target=Endpoint(node=target_node, port=target_port),
    )


def image_source(
    width: int = 1000, height: int = 700, content_hash: str = "item-1"
) -> dict[str, PortValueBase]:
    """Build the outputs of an image input block."""
    return {"image": ImageValue(image=ImageRef(content_hash=content_hash, width=width, height=height))}


def model_versions(workflow: Workflow, version: str = "model-v1") -> dict[str, str]:
    """Give every model slot of a workflow (the nodes with a class set) the same model version.

    Args:
        workflow: The workflow.
        version: Version to give.

    Returns:
        Model version per model-slot node id.
    """
    return {node.id: version for node in workflow.nodes if node.class_set}


def cascade_workflow() -> Workflow:
    """Template 4 with slicing: Slice -> Detect -> Stitch -> Filter -> Crop -> Classify -> Report."""
    return Workflow(
        nodes=(
            node("in", "image_input@1"),
            node("slice", "slice@1", {"tile_size": 640, "overlap": 0.2}),
            node("det", "fake_detect@1", class_set=("vehicle", "person")),
            node("stitch", "stitch@1"),
            node("filter", "class_filter@1", {"classes": ["person"]}),
            node("crop", "crop@1"),
            node("cls", "fake_classify@1", class_set=("car", "truck", "bus")),
            node("out", "report@1"),
        ),
        edges=(
            edge("e1", "in.image", "slice.image"),
            edge("e2", "slice.tiles", "det.tiles"),
            edge("e3", "det.detections", "stitch.detections"),
            edge("e4", "stitch.detections", "filter.detections"),
            edge("e5", "filter.detections", "crop.detections"),
            edge("e6", "in.image", "crop.image"),
            edge("e7", "crop.crops", "cls.crops"),
            edge("e8", "cls.classifications", "out.classifications"),
            edge("e9", "stitch.detections", "out.detections"),
        ),
    )


def gated_workflow(gate_class: str = "person") -> Workflow:
    """Template 5: Detect -> Condition(class present) gates a second detector; Report reads both."""
    return Workflow(
        nodes=(
            node("in", "image_input@1"),
            node("slice", "slice@1"),
            node("det", "fake_detect@1", class_set=("person", "vehicle")),
            node("cond", "condition@1", {"classes": [gate_class]}),
            node("det2", "fake_detect@1", class_set=("car",)),
            node("out", "report@1"),
        ),
        edges=(
            edge("e1", "in.image", "slice.image"),
            edge("e2", "slice.tiles", "det.tiles"),
            edge("e3", "det.detections", "cond.detections"),
            edge("e4", "slice.tiles", "det2.tiles"),
            edge("e5", "cond.signal", "det2.when"),
            edge("e6", "det2.detections", "out.detections"),
        ),
    )


def fan_in_registry() -> BlockRegistry:
    """Build a registry with the built-in blocks (Input included) plus the fake detector."""
    registry = builtin_registry()
    registry.register(FakeDetect())
    return registry


def fan_in_workflow(swap_edges: bool = False) -> Workflow:
    """Build a workflow whose Stitch takes the detections of two detectors on one input.

    Args:
        swap_edges: Save the two edges into Stitch in the opposite order.

    Returns:
        Input, Slice (tile 50, overlap 0.2), two fake detectors and Stitch (with its ``tiles`` input).
    """
    joins = [edge("e4", "d1.detections", "join.detections"), edge("e5", "d2.detections", "join.detections")]
    return Workflow(
        nodes=(
            node("in", "input@1"),
            node("cut", "slice@1", {"tile_size": 50, "overlap_ratio": 0.2}),
            node("d1", "fake_detect@1", {"box": [1, 1, 11, 11], "score": 0.9}, ("car",)),
            node("d2", "fake_detect@1", {"box": [1, 1, 11, 11], "score": 0.5}, ("car",)),
            node("join", "stitch@1"),
        ),
        edges=(
            edge("e1", "in.image", "cut.image"),
            edge("e2", "cut.tiles", "d1.tiles"),
            edge("e3", "cut.tiles", "d2.tiles"),
            *(reversed(joins) if swap_edges else joins),
            edge("e6", "cut.tiles", "join.tiles"),
        ),
    )


def input_chain_workflow() -> Workflow:
    """Build the catalog chain Input -> Slice -> detector -> Stitch (with tiles) -> NMS.

    Returns:
        A workflow of the real ``input@1``, ``slice@1``, ``stitch@1`` and ``nms@1`` blocks around the fake
        detector (the built-in catalog has no model block yet); run it with ``fan_in_registry``.
    """
    return Workflow(
        nodes=(
            node("in", "input@1"),
            node("cut", "slice@1", {"tile_size": 50, "overlap_ratio": 0.2}),
            node("det", "fake_detect@1", {"box": [1, 1, 11, 11], "score": 0.9}, ("car",)),
            node("join", "stitch@1"),
            node("nms", "nms@1"),
        ),
        edges=(
            edge("e1", "in.image", "cut.image"),
            edge("e2", "cut.tiles", "det.tiles"),
            edge("e3", "det.detections", "join.detections"),
            edge("e4", "cut.tiles", "join.tiles"),
            edge("e5", "join.detections", "nms.detections"),
        ),
    )
