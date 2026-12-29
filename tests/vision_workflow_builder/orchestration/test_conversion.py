"""Tests for vision_workflow_builder.orchestration.conversion."""

from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from tests.vision_workflow_builder.blocks.predict.test_service import add_model
from tests.vision_workflow_builder.conftest import FakeClock

from vision_workflow_builder.blocks._registry import PIPELINE_BLOCKS
from vision_workflow_builder.orchestration.conversion import (
    CONVERSION_NOTE,
    ConversionPaths,
    ConversionResult,
    convert_project,
)
from vision_workflow_builder.projects.errors import ProjectError
from vision_workflow_builder.projects.pipeline_versions import PipelineVersionService
from vision_workflow_builder.projects.service import ProjectService
from vision_workflow_builder.projects.workflow_versions import WorkflowVersionService
from vision_workflow_builder.storage.ids import new_id
from vision_workflow_builder.storage.model_tables import ProjectModel
from vision_workflow_builder.storage.pipeline_tables import PipelineVersion
from vision_workflow_builder.storage.project_tables import Task
from vision_workflow_builder.storage.run_tables import Artifact, BlockRun, BlockRunInput
from vision_workflow_builder.storage.tables import ActivityRecord
from vision_workflow_builder.workflow.hashing import hash_json

VERSIONS = PipelineVersionService(PIPELINE_BLOCKS.port_catalog())
IMPORT_PARAMS = {
    "source_path": None,
    "target": {"mode": "new", "name": None},
    "job_size": 50,
    "sampling": {"by": "time", "fps": 1.0},
    "frame_format": "jpg",
    "output": "all_runs",
    "adopted": True,
    "predict_only": False,
}


@pytest.fixture
def paths(tmp_path: Path) -> ConversionPaths:
    """Give a workspace folder and its activity folder.

    Args:
        tmp_path: Temporary folder.

    Returns:
        The folders conversion reads.
    """
    return ConversionPaths(tmp_path, tmp_path / "activities")


def add_tasks(session: Session, clock: FakeClock, project_id: str, count: int) -> list[str]:
    """Insert tasks one second apart.

    Args:
        session: Write session.
        clock: Fake clock.
        project_id: Project identifier.
        count: Number of tasks.

    Returns:
        The task ids, oldest first.
    """
    ids = []
    for index in range(count):
        now = clock()
        task = Task(
            id=f"t{index}",
            project_id=project_id,
            name=f"T{index}",
            source_kind="folder",
            job_size=10,
            item_count=1,
            created_at=now,
            updated_at=now,
        )
        session.add(task)
        ids.append(task.id)
    session.flush()
    return ids


def save_graph(session: Session, project_id: str, *model_ids: str) -> int:
    """Save an item graph whose Detect blocks pick models (no registry check).

    Args:
        session: Write session.
        project_id: Project identifier.
        *model_ids: One Detect block per model, in order.

    Returns:
        The version number.
    """
    nodes: list[dict[str, Any]] = [{"id": "in", "block": "input@1", "params": {}}]
    nodes += [
        {"id": f"d{i}", "block": "detect@1", "params": {"model_id": m}} for i, m in enumerate(model_ids)
    ]
    version, _ = WorkflowVersionService().save(
        session, project_id, {"schema_version": 1, "nodes": nodes, "edges": []}
    )
    return version.number


def add_prediction(
    session: Session,
    clock: FakeClock,
    project_id: str,
    *,
    status: str = "done",
    params: dict[str, Any] | None = None,
    results: Path | None = None,
) -> str:
    """Insert a ``workflow.run`` activity row and, when asked, its results folder.

    Args:
        session: Write session.
        clock: Fake clock.
        project_id: Project identifier.
        status: Activity status.
        params: Stored params; version 1 over two items by default.
        results: Activities folder in which to write ``<id>/results/r.json``; none when ``None``.

    Returns:
        The activity id.
    """
    activity_id = new_id()
    started = clock()
    session.add(
        ActivityRecord(
            id=activity_id,
            kind="workflow.run",
            project_id=project_id,
            queue="cpu",
            status=status,
            payload={
                "params": {"workflow_version": 1, "item_count": 2} if params is None else params,
                "result": {"items": 2, "done": 2, "failed": 0, "workflow_hash": "h1"},
            },
            created_at=started,
            updated_at=clock(),
        )
    )
    session.flush()
    if results is not None:
        folder = results / activity_id / "results"
        folder.mkdir(parents=True)
        (folder / "r.json").write_text("{}", encoding="utf-8")
    return activity_id


def runs_of(session: Session, project_id: str) -> list[BlockRun]:
    """List a project's block runs in creation order.

    Args:
        session: Open session.
        project_id: Project identifier.

    Returns:
        The rows.
    """
    query = select(BlockRun).where(BlockRun.project_id == project_id).order_by(BlockRun.created_at)
    return list(session.scalars(query))


def linked(session: Session, project_id: str) -> set[str]:
    """List the models linked to a project.

    Args:
        session: Open session.
        project_id: Project identifier.

    Returns:
        Their ids.
    """
    return set(session.scalars(select(ProjectModel.model_id).where(ProjectModel.project_id == project_id)))


def test_a_project_without_tasks_gets_no_canvas_but_its_graph_models_are_linked(
    session: Session, clock: FakeClock, paths: ConversionPaths
) -> None:
    """Nothing is saved without tasks; the models the item graph pins are linked for a later Predict."""
    project_id = ProjectService(clock).create(session, "P").id
    assert convert_project(session, project_id, VERSIONS, paths) == ConversionResult(False, None)
    model_id = add_model(session, project_id, "detection", ["car"], linked=False)
    save_graph(session, project_id, model_id, "gone")
    add_prediction(session, clock, project_id)

    assert convert_project(session, project_id, VERSIONS, paths) == ConversionResult(False, None)
    assert session.scalar(select(func.count(PipelineVersion.id))) == 0
    assert runs_of(session, project_id) == []
    assert linked(session, project_id) == {model_id}


@pytest.mark.parametrize("task_count", [1, 3])
def test_tasks_alone_give_an_up_to_date_import_block_once(
    session: Session, clock: FakeClock, paths: ConversionPaths, task_count: int
) -> None:
    """Canvas v1 is one adopted Import block holding every task; a second call changes nothing."""
    project_id = ProjectService(clock).create(session, "P").id
    task_ids = add_tasks(session, clock, project_id, task_count)

    assert convert_project(session, project_id, VERSIONS, paths) == ConversionResult(True, 1)
    version = VERSIONS.latest(session, project_id)
    assert version.note == CONVERSION_NOTE
    document = version.document or {}
    assert [(node["id"], node["block"], node["params"]) for node in document["nodes"]] == [
        ("import_1", "import_data@1", IMPORT_PARAMS)
    ]
    assert document["edges"] == []
    (run,) = runs_of(session, project_id)
    parts = {
        "type": "import_data",
        "version": 1,
        "params_hash": hash_json(IMPORT_PARAMS),
        "inputs": {},
        "extra": {"source": None, "target": IMPORT_PARAMS["target"], "sampling": IMPORT_PARAMS["sampling"]},
    }
    assert (run.block_id, run.kind, run.state, run.adopted, run.pipeline_run_id, run.activity_id) == (
        "import_1",
        "block",
        "done",
        True,
        None,
        None,
    )
    assert run.outputs == {"task_ids": task_ids}
    assert (run.params_hash, run.fingerprint_parts, run.fingerprint) == (
        hash_json(IMPORT_PARAMS),
        parts,
        hash_json(parts),
    )
    tasks = session.scalars(select(Task).order_by(Task.created_at)).all()
    assert (run.started_at, run.finished_at) == (tasks[0].created_at, tasks[-1].created_at)

    assert convert_project(session, project_id, VERSIONS, paths) == ConversionResult(False, 1)
    assert session.scalar(select(func.count(PipelineVersion.id))) == 1
    assert len(runs_of(session, project_id)) == 1


def test_graph_and_past_predictions_become_a_predict_block_with_adopted_runs(
    session: Session, clock: FakeClock, paths: ConversionPaths
) -> None:
    """Each done past prediction is an adopted Predict run fed by Import; the graph's models are linked."""
    project_id = ProjectService(clock).create(session, "P").id
    add_tasks(session, clock, project_id, 2)
    first, second, old = (
        add_model(session, project_id, "detection", ["car"], linked=False) for _ in range(3)
    )
    save_graph(session, project_id, old)
    latest = save_graph(session, project_id, first, second)
    kept = add_prediction(session, clock, project_id, results=paths.activities)
    lost = add_prediction(
        session, clock, project_id, params={"workflow_version": 2, "scope": {"kind": "task"}}
    )
    add_prediction(session, clock, project_id, status="failed")
    add_prediction(session, clock, project_id, params={"block_run_id": "r1", "workflow_version": 1})
    add_prediction(session, clock, "elsewhere-project")

    assert convert_project(session, project_id, VERSIONS, paths) == ConversionResult(True, 1)
    document = VERSIONS.latest(session, project_id).document or {}
    predict = document["nodes"][1]
    assert (predict["id"], predict["block"]) == ("predict_1", "predict@1")
    assert predict["params"] == {
        "model_id": first,
        "graph": {"mode": "version", "number": latest},
        "scope": "all",
    }
    assert [(edge["source"], edge["target"]) for edge in document["edges"]] == [
        ({"node": "import_1", "port": "items"}, {"node": "predict_1", "port": "items"})
    ]
    assert linked(session, project_id) == {first, second, old}

    imported, adopted_kept, adopted_lost = runs_of(session, project_id)
    assert [
        (run.activity_id, run.state, run.adopted, run.fingerprint) for run in (adopted_kept, adopted_lost)
    ] == [
        (kept, "done", True, None),
        (lost, "output_removed", True, None),
    ]
    assert adopted_kept.params_hash == hash_json(predict["params"])
    assert adopted_kept.outputs == {
        "activity_id": kept,
        "summary": {
            "item_count": 2,
            "graph": {"mode": "version", "number": 1, "hash": "h1"},
            "items": 2,
            "done": 2,
            "failed": 0,
        },
    }
    assert adopted_lost.outputs["summary"]["scope"] == {"kind": "task"}
    (artifact,) = session.scalars(select(Artifact)).all()
    assert (artifact.block_run_id, artifact.role, artifact.location, artifact.path) == (
        adopted_kept.id,
        "output",
        "activity",
        f"activities/{kept}/results",
    )
    assert adopted_kept.bytes_output == artifact.bytes == 2
    inputs = session.scalars(select(BlockRunInput).order_by(BlockRunInput.id)).all()
    assert [
        (row.block_run_id, row.port, row.upstream_block_run_id, row.upstream_fingerprint) for row in inputs
    ] == [
        (adopted_kept.id, "items", imported.id, None),
        (adopted_lost.id, "items", imported.id, None),
    ]


@pytest.mark.parametrize(
    ("with_graph", "graph", "runs"),
    [(True, {"mode": "version", "number": 1}, 0), (False, {"mode": "implicit"}, 1)],
)
def test_predict_block_from_only_a_graph_or_only_past_predictions(
    session: Session,
    clock: FakeClock,
    paths: ConversionPaths,
    with_graph: bool,
    graph: dict[str, Any],
    runs: int,
) -> None:
    """A graph alone gives a Predict block with no run; past runs without a graph use the implicit graph."""
    project_id = ProjectService(clock).create(session, "P").id
    add_tasks(session, clock, project_id, 1)
    if with_graph:
        save_graph(session, project_id)
    else:
        add_prediction(session, clock, project_id, results=paths.activities)

    assert convert_project(session, project_id, VERSIONS, paths) == ConversionResult(True, 1)
    predict = (VERSIONS.latest(session, project_id).document or {})["nodes"][1]
    assert predict["params"] == {"model_id": None, "graph": graph, "scope": "all"}
    assert len(runs_of(session, project_id)) == 1 + runs
    assert linked(session, project_id) == set()


def test_an_existing_canvas_or_an_archived_project_is_left_alone(
    session: Session, clock: FakeClock, paths: ConversionPaths
) -> None:
    """A project with a canvas keeps it; an archived project is refused."""
    projects = ProjectService(clock)
    project_id = projects.create(session, "P").id
    add_tasks(session, clock, project_id, 1)
    VERSIONS.save(session, project_id, {"schema_version": 1, "nodes": [], "edges": []})
    assert convert_project(session, project_id, VERSIONS, paths) == ConversionResult(False, 1)
    assert runs_of(session, project_id) == []

    archived = projects.create(session, "Q").id
    projects.archive(session, archived)
    with pytest.raises(ProjectError) as caught:
        convert_project(session, archived, VERSIONS, paths)
    assert caught.value.code == "project_archived"
