"""Tests for vision_workflow_builder.tasks.workflow_runs."""

import json
import os
import time
from collections.abc import Iterator
from functools import partial
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session
from tests.fixtures.models.onnx_builder import detector_model
from tests.fixtures.workflow.blocks import cascade_workflow, edge, model_versions, node
from tests.vision_workflow_builder.workers.test_run_workflow import detect_params, make_items, run_worker

from vision_workflow_builder.activities.kinds import WORKFLOW_RUN_KIND, KindRegistry
from vision_workflow_builder.activities.models import Activity, ActivityPriority, ActivityStatus
from vision_workflow_builder.activities.runner import ActivityRunner, RunnerOptions
from vision_workflow_builder.activities.scheduler import Scheduler
from vision_workflow_builder.activities.settings import INPUT_FILE_NAME, INPUT_FILE_PARAM, LauncherSettings
from vision_workflow_builder.activities.store import InMemoryActivityStore
from vision_workflow_builder.models.errors import ModelError, ModelErrorCode
from vision_workflow_builder.models.service import ModelImportSpec, ModelService, prepare_import
from vision_workflow_builder.projects.catalog import ClassCatalog
from vision_workflow_builder.projects.errors import ProjectError
from vision_workflow_builder.projects.models import ClassSpec
from vision_workflow_builder.projects.service import ProjectService
from vision_workflow_builder.projects.workflow_versions import WorkflowVersionService
from vision_workflow_builder.storage.blobs import BlobStore
from vision_workflow_builder.storage.ids import new_id
from vision_workflow_builder.storage.project_tables import Item, Task
from vision_workflow_builder.tasks.errors import TaskError
from vision_workflow_builder.tasks.workflow_runs import (
    finalise_workflow_run,
    prepare_run_params,
    read_result_file,
    submit_workflow_run,
)
from vision_workflow_builder.workflow.graph import Workflow
from vision_workflow_builder.workflow.serialization import workflow_hash, workflow_to_document

REPO_ROOT = Path(__file__).resolve().parents[3]
WORKER_TIMEOUT_SECONDS = 120.0


class NullSink:
    """Event sink that drops everything."""

    def publish(self, event_type: str, data: dict[str, Any], activity_id: str | None = None) -> None:
        """Ignore a live event.

        Args:
            event_type: Event type.
            data: Payload.
            activity_id: Activity.
        """


class FakeRunner:
    """Records what is submitted."""

    def __init__(self) -> None:
        """Start with nothing submitted."""
        self.calls: list[tuple[str, dict[str, Any], str, object, dict[str, Any]]] = []

    def submit(
        self,
        kind: str,
        params: dict[str, Any],
        *,
        project_id: str,
        priority: object,
        large_input: dict[str, Any],
    ) -> str:
        """Record a submission.

        Args:
            kind: Activity kind.
            params: Parameters stored with the activity.
            project_id: Project id.
            priority: Priority.
            large_input: Worker input too big for the database.

        Returns:
            A fake activity id.
        """
        self.calls.append((kind, params, project_id, priority, large_input))
        return "activity-1"


@pytest.fixture
def project(session: Session, tmp_path: Path) -> Iterator[SimpleNamespace]:
    """Create a project with classes, one saved workflow version and three items with blobs.

    Args:
        session: Database session.
        tmp_path: Temporary folder.

    Yields:
        The project id, blob store and item ids.
    """
    project_id = ProjectService().create(session, "P").id
    ClassCatalog().update_classes(
        session, project_id, [ClassSpec(name=name) for name in ("vehicle", "person", "car", "truck", "bus")]
    )
    WorkflowVersionService().save(session, project_id, workflow_to_document(cascade_workflow()))
    blobs = BlobStore(tmp_path / "blobs")
    task = Task(id=new_id(), project_id=project_id, name="T", source_kind="folder", job_size=10, item_count=3)
    session.add(task)
    session.flush()
    ids = []
    for position, entry in enumerate(make_items(tmp_path / "src", 3)):
        digest = blobs.put(Path(entry["path"]).read_bytes())
        item = Item(
            id=new_id(),
            task_id=task.id,
            kind="image",
            position=position,
            blob_hash=digest,
            size_bytes=1,
            source_name=f"i{position}.png",
        )
        session.add(item)
        ids.append(item.id)
    session.flush()
    yield SimpleNamespace(project_id=project_id, blobs=blobs, ids=ids)


def test_prepare_builds_the_worker_input(session: Session, project: SimpleNamespace) -> None:
    """The input carries the canonical document, its hash, the classes and the blob path of each item."""
    params = prepare_run_params(
        session, project.blobs, project.project_id, 1, [project.ids[2], project.ids[0], project.ids[2]]
    )
    assert params["workflow_hash"] == workflow_hash(cascade_workflow())
    assert params["workflow"] == workflow_to_document(cascade_workflow())
    assert [entry["name"] for entry in params["classes"]] == ["vehicle", "person", "car", "truck", "bus"]
    assert [entry["item_id"] for entry in params["items"]] == [project.ids[2], project.ids[0]]
    assert Path(params["items"][0]["path"]) == project.blobs.path_for(params["items"][0]["content_hash"])
    assert Path(params["items"][0]["path"]).is_file()


def save_detect_version(session: Session, project_id: str, model_id: str) -> None:
    """Save ``Input -> Detect`` as version 2 of the project's workflow.

    Args:
        session: Database session.
        project_id: Project id.
        model_id: Model the Detect node names.
    """
    workflow = Workflow(
        nodes=(node("in", "input@1"), node("det", "detect@1", {"model_id": model_id}, ("person", "car"))),
        edges=(edge("e1", "in.image", "det.image"),),
    )
    WorkflowVersionService().save(session, project_id, workflow_to_document(workflow))


def test_prepare_resolves_the_detect_models(
    session: Session, project: SimpleNamespace, tmp_path: Path
) -> None:
    """A Detect node gets the version of its model (over a given one) and the worker gets the model file."""
    path = tmp_path / "model.onnx"
    path.write_bytes(detector_model([(32, 32, 8, 8, 0, 0.9)], 2))
    content, name, facts = prepare_import(ModelImportSpec(path=str(path), class_names=("person", "car")))
    version = project.blobs.put(content)
    model = ModelService().create(session, name, version, len(content), facts)
    save_detect_version(session, project.project_id, model.id)
    params = prepare_run_params(
        session, project.blobs, project.project_id, 2, project.ids, {"det": "stale", "x": "v"}
    )
    assert params["model_versions"] == {"det": version, "x": "v"}
    assert params["models"][model.id]["path"] == str(project.blobs.path_for(version))
    save_detect_version(session, project.project_id, "gone")
    with pytest.raises(ModelError) as unknown:
        prepare_run_params(session, project.blobs, project.project_id, 3, project.ids)
    assert unknown.value.code == ModelErrorCode.MODEL_NOT_FOUND


def test_prepare_treats_video_frames_like_images(session: Session, project: SimpleNamespace) -> None:
    """A video frame item is given to the worker with its blob, exactly like an image ."""
    task_id = session.scalars(select(Item.task_id)).first()
    frame = Item(
        id=new_id(),
        task_id=task_id,
        kind="frame",
        position=3,
        blob_hash=session.get(Item, project.ids[0]).blob_hash,  # type: ignore[union-attr]
        size_bytes=1,
        source_name="v.mp4",
        frame_index=12,
        timestamp_seconds=0.5,
    )
    session.add(frame)
    session.flush()
    (entry,) = prepare_run_params(session, project.blobs, project.project_id, 1, [frame.id])["items"]
    assert entry["item_id"] == frame.id and Path(entry["path"]).is_file()


@pytest.mark.parametrize("ids", [[], ["nope"]])
def test_prepare_refuses_bad_item_lists(session: Session, project: SimpleNamespace, ids: list[str]) -> None:
    """No item, or an item outside the project, is a validation error."""
    with pytest.raises(TaskError):
        prepare_run_params(session, project.blobs, project.project_id, 1, ids)


def test_prepare_refuses_an_unknown_version(session: Session, project: SimpleNamespace) -> None:
    """A workflow version that does not exist is refused."""
    with pytest.raises(ProjectError):
        prepare_run_params(session, project.blobs, project.project_id, 9, project.ids)


def test_submit_queues_the_activity(session: Session, project: SimpleNamespace) -> None:
    """The activity is submitted with the prepared input for the project."""
    runner = FakeRunner()
    submit_workflow_run(runner, session, project.blobs, project.project_id, 1, project.ids)  # type: ignore[arg-type]
    kind, params, project_id, priority, large_input = runner.calls[0]
    assert (kind, project_id, priority) == (WORKFLOW_RUN_KIND, project.project_id, ActivityPriority.NORMAL)
    assert params == {"workflow_version": 1, "item_count": 3}
    assert len(large_input["items"]) == 3 and "workflow" in large_input


def test_worker_output_is_finalised(session: Session, project: SimpleNamespace, tmp_path: Path) -> None:
    """The finaliser reads the worker's result files and reports the counts, failures and skips."""
    params = prepare_run_params(
        session, project.blobs, project.project_id, 1, project.ids, model_versions(cascade_workflow())
    )
    params["classes"] = [
        {"id": entry["name"], "name": entry["name"]} for entry in params["classes"]
    ]  # fixture ids
    activities = tmp_path / "activities"
    code, messages = run_worker(activities / "a1", params)
    assert code == 0, messages[-1].payload
    result = next(message.payload["result"] for message in messages if message.type.value == "result")
    activity = SimpleNamespace(id="a1")
    summary = finalise_workflow_run(activities, activity, result)  # type: ignore[arg-type]
    assert summary["done"] == 3 and summary["failed_items"] == [] and summary["skipped_nodes"] >= 0
    assert summary["results"] == "results"
    # The Output block's report files sit next to the result files and are not counted.
    (activities / "a1" / "results" / "extra.report.json").write_text(json.dumps({"regions": []}))
    assert finalise_workflow_run(activities, activity, result)["done"] == 3  # type: ignore[arg-type]
    (activities / "a1" / "results" / "extra.json").write_text(
        json.dumps(
            {"item_id": "x", "status": "failed", "error": {"code": "boom"}, "trace": [{"status": "skipped"}]}
        )
    )
    with pytest.raises(TaskError):
        finalise_workflow_run(activities, activity, result)  # type: ignore[arg-type]
    summary = finalise_workflow_run(activities, activity, result | {"items": 4})  # type: ignore[arg-type]
    assert summary["failed_items"] == [{"item_id": "x", "code": "boom"}] and summary["skipped_nodes"] >= 1


@pytest.mark.parametrize("text", ["not json", "[1]"])
def test_unreadable_result_files_are_refused(tmp_path: Path, text: str) -> None:
    """A result file that is not a JSON object is a validation error."""
    path = tmp_path / "x.json"
    path.write_text(text)
    with pytest.raises(TaskError):
        read_result_file(path)
    with pytest.raises(TaskError):
        read_result_file(tmp_path / "missing.json")


def wait_for_status(runner: ActivityRunner, activity_id: str) -> Activity:
    """Wait until an activity reaches a final state.

    Args:
        runner: Runner that owns the activity.
        activity_id: Activity to follow.

    Returns:
        The finished activity.
    """
    deadline = time.monotonic() + WORKER_TIMEOUT_SECONDS
    while time.monotonic() < deadline:
        activity = runner.get(activity_id)
        if activity.is_terminal:
            return activity
        time.sleep(0.05)
    raise AssertionError(f"activity {activity_id} did not finish: {runner.get(activity_id).status}")


def test_real_worker_subprocess_runs_through_the_runner(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The worker runs as a real subprocess started by the runner, reads its input file and is finalised."""
    for name in [name for name in os.environ if name.startswith("COV_CORE_")]:
        monkeypatch.delenv(name)  # workers are excluded from coverage
    activities = tmp_path / "activities"
    options = RunnerOptions(
        launcher_settings=LauncherSettings(heartbeat_timeout=120, cancel_grace=5, monitor_interval=0.05),
        worker_env={"PYTHONPATH": str(REPO_ROOT / "src")},
        wake_interval=0.05,
    )
    runner = ActivityRunner(
        Scheduler(InMemoryActivityStore()), KindRegistry(), NullSink(), activities, options=options
    )
    runner.register_finaliser(WORKFLOW_RUN_KIND, partial(finalise_workflow_run, activities))
    runner.start()
    try:
        started = runner.submit(WORKFLOW_RUN_KIND, {"item_count": 1}, large_input=detect_params(tmp_path))
        finished = wait_for_status(runner, started.id)
    finally:
        runner.stop()
    assert finished.status is ActivityStatus.DONE, finished.error
    assert finished.params == {"item_count": 1, INPUT_FILE_PARAM: INPUT_FILE_NAME}
    assert finished.result is not None
    assert (finished.result["items"], finished.result["done"], finished.result["failed_items"]) == (1, 1, [])
    assert (activities / started.id / "results" / "item0.json").exists()
