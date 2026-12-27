"""Tests for vision_workflow_builder.models.project_links."""

from functools import partial
from pathlib import Path

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session
from tests.fixtures.models.onnx_builder import detector_model
from tests.vision_workflow_builder.conftest import FakeClock

from vision_workflow_builder.blocks._registry import PIPELINE_BLOCKS
from vision_workflow_builder.models.errors import ModelError
from vision_workflow_builder.models.project_links import ProjectModelService, blocks_using, link_imported
from vision_workflow_builder.models.service import ModelImportSpec, ModelView, import_model
from vision_workflow_builder.projects.errors import ProjectError
from vision_workflow_builder.projects.pipeline_versions import PipelineVersionService
from vision_workflow_builder.projects.service import ProjectService
from vision_workflow_builder.projects.workflow_versions import WorkflowVersionService
from vision_workflow_builder.storage.blobs import BlobStore
from vision_workflow_builder.storage.model_tables import ModelRecord, ProjectModel

LINKS = ProjectModelService()
NAMES = {"names": "{0: 'person', 1: 'car'}"}


def new_model(session: Session, tmp_path: Path, score: float = 0.9) -> ModelView:
    """Import a distinct synthetic detector (the score makes each file different).

    Args:
        session: Write session.
        tmp_path: Temporary folder.
        score: Score of its single anchor.

    Returns:
        The model.
    """
    path = tmp_path / f"m{score}.onnx"
    path.write_bytes(detector_model([(32, 32, 8, 8, 1, score)], 2, metadata=NAMES))
    return import_model(BlobStore(tmp_path / "blobs"), lambda run: run(session), ModelImportSpec(str(path)))


def save_workflow(session: Session, project_id: str, picks: dict[str, str]) -> None:
    """Save a workflow document whose model blocks pick models (no registry check).

    Args:
        session: Write session.
        project_id: Project identifier.
        picks: Model id per block id; the block ``keep`` names no model.
    """
    nodes = [{"id": node_id, "block": "detect@1", "params": {"model_id": m}} for node_id, m in picks.items()]
    nodes.append({"id": "keep", "block": "input@1", "params": {}})
    WorkflowVersionService().save(session, project_id, {"schema_version": 1, "nodes": nodes, "edges": []})


def test_link_is_idempotent_and_listed_oldest_first(
    session: Session, clock: FakeClock, tmp_path: Path
) -> None:
    """Linking twice keeps one link; the list shows the project's models by link time and no others."""
    first, second = (
        ProjectService(clock).create(session, "A").id,
        ProjectService(clock).create(session, "B").id,
    )
    older, newer, other = (new_model(session, tmp_path, score) for score in (0.5, 0.6, 0.7))
    assert LINKS.link(session, first, newer.id) == (newer, True)
    assert LINKS.link(session, first, older.id) == (older, True)
    assert LINKS.link(session, first, older.id) == (older, False)
    LINKS.link(session, second, other.id)
    assert LINKS.list_models(session, first) == [newer, older]
    assert LINKS.list_models(session, second) == [other]


def test_unknown_and_archived_targets_are_refused(session: Session, clock: FakeClock, tmp_path: Path) -> None:
    """A missing project or model, or an archived project, is refused by every operation that needs it."""
    projects = ProjectService(clock)
    project = projects.create(session, "A").id
    archived = projects.create(session, "B").id
    model = new_model(session, tmp_path)
    projects.archive(session, archived)
    with pytest.raises(ProjectError, match="does not exist"):
        LINKS.list_models(session, "gone")
    for call in (LINKS.link, LINKS.unlink):
        with pytest.raises(ProjectError, match="archived"):
            call(session, archived, model.id)
        with pytest.raises(ModelError) as missing:
            call(session, project, "gone")
        assert missing.value.code == "model_not_found"


def test_unlink_removes_only_the_link(session: Session, clock: FakeClock, tmp_path: Path) -> None:
    """Removing keeps the model row and the other projects' links; removing again changes nothing."""
    projects = ProjectService(clock)
    first, second = projects.create(session, "A").id, projects.create(session, "B").id
    model = new_model(session, tmp_path)
    LINKS.link(session, first, model.id)
    LINKS.link(session, second, model.id)
    LINKS.unlink(session, first, model.id)
    LINKS.unlink(session, first, model.id)
    assert LINKS.list_models(session, first) == [] and LINKS.list_models(session, second) == [model]
    assert session.get(ModelRecord, model.id) is not None


def test_unlink_is_refused_while_the_latest_workflow_uses_the_model(
    session: Session, clock: FakeClock, tmp_path: Path
) -> None:
    """The refusal lists the blocks of the latest version only; an older version does not count."""
    project = ProjectService(clock).create(session, "A").id
    model, other = new_model(session, tmp_path, 0.5), new_model(session, tmp_path, 0.6)
    LINKS.link(session, project, model.id)
    assert blocks_using(session, project, model.id) == []
    save_workflow(session, project, {"d1": model.id, "d2": other.id, "d3": model.id})
    with pytest.raises(ModelError) as refused:
        LINKS.unlink(session, project, model.id)
    assert refused.value.code == "model_in_use"
    expected = [{"block_id": "d1", "kind": "detect"}, {"block_id": "d3", "kind": "detect"}]
    assert refused.value.params == {"model_id": model.id, "blocks": expected}
    assert session.get(ProjectModel, (project, model.id)) is not None
    save_workflow(session, project, {"d2": other.id})
    LINKS.unlink(session, project, model.id)
    assert LINKS.list_models(session, project) == []


def test_predict_blocks_of_the_latest_canvas_use_the_model_before_item_graph_blocks(
    session: Session, clock: FakeClock, tmp_path: Path
) -> None:
    """Predict blocks of the latest canvas come first, then the model blocks of the latest item graph."""
    project = ProjectService(clock).create(session, "A").id
    model, other = new_model(session, tmp_path, 0.5), new_model(session, tmp_path, 0.6)
    canvas = PipelineVersionService(PIPELINE_BLOCKS.port_catalog(), clock)
    nodes = [
        {"id": "p1", "block": "predict@1", "params": {"model_id": model.id}},
        {"id": "p2", "block": "predict@1", "params": {"model_id": other.id}},
        {"id": "imp", "block": "import_data@1", "params": {}},
    ]
    canvas.save(session, project, {"schema_version": 1, "nodes": nodes, "edges": []})
    save_workflow(session, project, {"d1": model.id})
    assert blocks_using(session, project, model.id) == [
        {"block_id": "p1", "kind": "predict"},
        {"block_id": "d1", "kind": "detect"},
    ]
    canvas.save(session, project, {"schema_version": 1, "nodes": nodes[1:], "edges": []})
    assert blocks_using(session, project, model.id) == [{"block_id": "d1", "kind": "detect"}]


def test_link_imported_follows_the_import_in_one_transaction(
    session: Session, clock: FakeClock, tmp_path: Path
) -> None:
    """An import with a project links the new model; an unknown project is refused."""
    project = ProjectService(clock).create(session, "A").id
    session.commit()
    path = tmp_path / "m.onnx"
    path.write_bytes(detector_model([(32, 32, 8, 8, 1, 0.9)], 2, metadata=NAMES))
    blobs = BlobStore(tmp_path / "blobs")
    with pytest.raises(ProjectError, match="does not exist"):
        import_model(
            blobs, lambda run: run(session), ModelImportSpec(str(path)), (), partial(link_imported, "x")
        )
    session.rollback()
    view = import_model(
        blobs, lambda run: run(session), ModelImportSpec(str(path)), (), partial(link_imported, project)
    )
    assert LINKS.list_models(session, project) == [view]
    assert session.scalars(select(ProjectModel.model_id)).all() == [view.id]
