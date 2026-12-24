"""Tests for vision_workflow_builder.workflow.registry (and the built-in registry built on it)."""

from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from tests.fixtures.workflow.blocks import (
    Condition,
    FakeDetect,
    ImageInput,
    NoParams,
    Slice,
    edge,
    image_source,
    make_catalog,
    model_versions,
    node,
)

from vision_workflow_builder.core.config import Settings
from vision_workflow_builder.web.app import create_app
from vision_workflow_builder.workers.run_workflow import build_registry
from vision_workflow_builder.workflow.blocks import builtin_registry
from vision_workflow_builder.workflow.errors import WorkflowError, WorkflowErrorCode
from vision_workflow_builder.workflow.executor import NodeStatus, execute
from vision_workflow_builder.workflow.graph import Workflow
from vision_workflow_builder.workflow.ports import DetectionsValue, PortKind, PortValueBase
from vision_workflow_builder.workflow.registry import BlockRegistry
from vision_workflow_builder.workflow.serialization import workflow_to_document
from vision_workflow_builder.workflow.spec import (
    BlockCategory,
    BlockContext,
    BlockRef,
    BlockSpec,
    BlockType,
    PortSpec,
)


class SliceV2(BlockType[NoParams]):
    """A second version of the slice block."""

    spec = BlockSpec(
        BlockRef("slice", 2),
        BlockCategory.PREPROCESS,
        NoParams,
        inputs=(PortSpec("image", PortKind.IMAGE),),
        outputs=(PortSpec("tiles", PortKind.TILES),),
    )

    def run(
        self, inputs: dict[str, PortValueBase], params: NoParams, context: BlockContext
    ) -> dict[str, PortValueBase]:
        """Not used."""
        raise AssertionError


def test_versions_live_side_by_side() -> None:
    """Two versions of a type are both registered; the latest is the highest."""
    registry = BlockRegistry([SliceV2(), Slice()])
    assert registry.versions("slice") == (1, 2)
    assert registry.latest("slice") == BlockRef("slice", 2)
    assert isinstance(registry.get(BlockRef("slice", 1)), Slice)
    assert registry.find(BlockRef("slice", 3)) is None
    assert BlockRef("slice", 2) in registry
    assert len(registry) == 2
    assert [block.spec.ref.version for block in registry] == [1, 2]
    assert registry.versions("nope") == ()


def test_duplicate_and_unknown_blocks_are_coded_errors() -> None:
    """Registering twice and asking for unknown blocks fail with codes."""
    registry = BlockRegistry([Slice()])
    with pytest.raises(WorkflowError) as duplicate:
        registry.register(Slice())
    assert duplicate.value.code is WorkflowErrorCode.DUPLICATE_BLOCK
    with pytest.raises(WorkflowError) as unknown:
        registry.get(BlockRef("detect", 1))
    assert unknown.value.code is WorkflowErrorCode.UNKNOWN_BLOCK
    with pytest.raises(WorkflowError) as no_type:
        registry.latest("detect")
    assert no_type.value.code is WorkflowErrorCode.UNKNOWN_BLOCK


BASE = "/api/v1/projects"
BUILTIN = [
    "attach_labels@1",
    "class_filter@1",
    "crop@1",
    "nms@1",
    "score_size_filter@1",
    "slice@1",
    "stitch@1",
]


def chain() -> Workflow:
    """Image -> Slice -> Detect -> Class filter -> Score/size filter -> NMS."""
    return Workflow(
        nodes=(
            node("in", "image_input@1"),
            node("slice", "slice@1"),
            node("det", "fake_detect@1", class_set=("car", "person")),
            node("cf", "class_filter@1", {"classes": ["car"]}),
            node("ss", "score_size_filter@1", {"min_score": 0.5}),
            node("nms", "nms@1"),
        ),
        edges=(
            edge("e1", "in.image", "slice.image"),
            edge("e2", "slice.tiles", "det.tiles"),
            edge("e3", "det.detections", "cf.detections"),
            edge("e4", "cf.detections", "ss.detections"),
            edge("e5", "ss.detections", "nms.detections"),
        ),
    )


def test_registry_lists_the_builtin_blocks_and_is_independent() -> None:
    """Every call gives a new registry with the built-in blocks; the worker uses the same ones."""
    registry = builtin_registry()
    assert [str(block.spec.ref) for block in registry] == BUILTIN
    registry.register(ImageInput())
    assert len(builtin_registry()) == len(BUILTIN)
    assert [str(block.spec.ref) for block in build_registry()] == BUILTIN


def test_blocks_run_in_the_engine() -> None:
    """A chain of the blocks runs; the fake detector's one box per tile lands in four distinct places.

    The box is the same in every tile frame, so NMS in the tile frame would keep one of them; in the
    original image the four boxes do not overlap and all stay.
    """
    registry = builtin_registry()
    for block in (ImageInput(), FakeDetect()):
        registry.register(block)
    workflow = chain()
    result = execute(
        workflow, registry, make_catalog(), {"in": image_source()}, model_versions=model_versions(workflow)
    )
    out = result.outputs["nms"]["detections"]
    assert isinstance(out, DetectionsValue) and len(out.items) == 4
    assert out.items[0].class_id == "car"


def test_skipped_branch_skips_the_blocks() -> None:
    """A false gate on the class filter skips it and everything after it, with typed empty outputs."""
    registry = builtin_registry()
    for block in (ImageInput(), FakeDetect(), Condition()):
        registry.register(block)
    base = chain()
    workflow = Workflow(
        nodes=(*base.nodes, node("cond", "condition@1", {"classes": ["person"]})),
        edges=(
            *base.edges,
            edge("e6", "det.detections", "cond.detections"),
            edge("e7", "cond.signal", "cf.when"),
        ),
    )
    result = execute(
        workflow, registry, make_catalog(), {"in": image_source()}, model_versions=model_versions(workflow)
    )
    status = {entry.node_id: entry.status for entry in result.trace}
    assert (status["cf"], status["ss"], status["nms"]) == (NodeStatus.SKIPPED,) * 3
    out = result.outputs["nms"]["detections"]
    assert isinstance(out, DetectionsValue) and out.items == () and out.skipped_by == "cond"


def test_validate_endpoint_knows_the_builtin_blocks(tmp_path: Path) -> None:
    """The default app accepts a workflow with the blocks and reports the unconnected input only."""
    app = create_app(Settings(workspace_dir=tmp_path), runtime=True)
    for block in (ImageInput(), FakeDetect()):
        app.state.blocks.register(block)
    with TestClient(app, base_url="http://localhost") as client:
        pid = client.post(BASE, json={"name": "P"}).json()["id"]
        classes = [{"name": "car"}, {"name": "person"}]
        ids = [entry["id"] for entry in client.put(f"{BASE}/{pid}/classes", json={"classes": classes}).json()]
        url = f"{BASE}/{pid}/workflow/validate"
        document = workflow_to_document(chain())
        document["nodes"] = [
            {**item, "class_set": ids} if item["id"] == "det" else item for item in document["nodes"]
        ]
        document["nodes"] = [
            {**item, "params": {"classes": ids[:1]}} if item["id"] == "cf" else item
            for item in document["nodes"]
        ]
        assert client.post(url, json={"document": document}).json() == {"valid": True, "issues": []}
        alone = {
            **document,
            "nodes": [item for item in document["nodes"] if item["id"] == "nms"],
            "edges": [],
        }
        issues = client.post(url, json={"document": alone}).json()["issues"]
        assert [issue["code"] for issue in issues] == ["workflow_required_input_missing"]
