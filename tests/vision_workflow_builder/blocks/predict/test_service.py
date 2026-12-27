"""Tests for vision_workflow_builder.blocks.predict.service."""

from contextlib import nullcontext
from pathlib import Path
from types import SimpleNamespace
from typing import Any, cast

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session
from tests.vision_workflow_builder.tasks.test_workflow_runs import project

from vision_workflow_builder.activities.kinds import WORKFLOW_RUN_KIND
from vision_workflow_builder.blocks.predict import service as predict_service
from vision_workflow_builder.blocks.predict.service import PredictService
from vision_workflow_builder.core.errors import AppError
from vision_workflow_builder.pipeline.launch import BLOCK_RUN_PARAM, LaunchRequest, UpstreamRun
from vision_workflow_builder.projects.catalog import ClassCatalog
from vision_workflow_builder.projects.workflow_versions import WorkflowVersionService
from vision_workflow_builder.storage.ids import new_id
from vision_workflow_builder.storage.model_tables import ModelRecord, ProjectModel
from vision_workflow_builder.storage.project_tables import Item
from vision_workflow_builder.tasks.workflow_runs import RESULTS_DIR

__all__ = ["project"]

HEADS = {
    "detection": "raw",
    "classification": "class_scores",
    "semantic_segmentation": "class_map",
    "zero_shot_detection": "text_queries",
}
OUTPUT_ONLY: dict[str, Any] = {
    "schema_version": 1,
    "nodes": [{"id": "in", "block": "input@1"}, {"id": "out", "block": "output@1"}],
    "edges": [
        {"id": "e1", "source": {"node": "in", "port": "image"}, "target": {"node": "out", "port": "image"}}
    ],
}


class RecordingRunner:
    """Records the activities submitted to it."""

    def __init__(self) -> None:
        """Start with nothing submitted."""
        self.calls: list[dict[str, Any]] = []

    def submit(self, kind: str, params: dict[str, Any], **options: Any) -> SimpleNamespace:
        """Record a submission.

        Args:
            kind: Activity kind.
            params: Stored parameters.
            **options: ``project_id`` and ``large_input``.

        Returns:
            An activity with a fixed id.
        """
        self.calls.append({"kind": kind, "params": params, **options})
        return SimpleNamespace(id="act-1")


def add_model(
    session: Session, project_id: str, task: str, class_names: list[str], *, linked: bool = True
) -> str:
    """Write a model row of a task, linked to the project unless told otherwise.

    Args:
        session: Write session.
        project_id: Project identifier.
        task: Model task.
        class_names: Class names in index order.
        linked: Whether the project uses the model.

    Returns:
        The model id.
    """
    model_id = new_id()
    session.add(
        ModelRecord(
            id=model_id,
            name=task,
            version=model_id.ljust(64, "0")[:64],
            task=task,
            format="onnx",
            input_width=64,
            input_height=64,
            head=HEADS[task],
            class_names=class_names,
            size_bytes=1,
        )
    )
    session.flush()
    if linked:
        session.add(ProjectModel(project_id=project_id, model_id=model_id))
        session.flush()
    return model_id


def request_for(
    project: SimpleNamespace, session: Session, params: dict[str, Any], *, upstream: bool = True
) -> LaunchRequest:
    """Build the launch request of a Predict run fed by the project's task.

    Args:
        project: The project fixture.
        session: Read session.
        params: The node's parameters.
        upstream: Whether an Import run feeds the ``items`` input.

    Returns:
        The request; the upstream outputs also name a task that is not in the project.
    """
    task_id = session.scalar(select(Item.task_id).where(Item.id == project.ids[0]))
    runs = (UpstreamRun("items", "imp-run", "import_1", "import_data", {"task_ids": ["gone", task_id]}),)
    return LaunchRequest(
        project_id=project.project_id,
        block_run_id="run-1",
        block_id="predict_1",
        block_type="predict",
        block_version=1,
        run_input={"params": params},
        upstream=runs if upstream else (),
    )


def launch(session: Session, project: SimpleNamespace, request: LaunchRequest) -> RecordingRunner:
    """Launch a run through a recording runner on the test session.

    Args:
        session: Database session.
        project: The project fixture.
        request: The run.

    Returns:
        The runner, with the submission recorded.
    """
    runner = RecordingRunner()
    factory = cast(Any, lambda: nullcontext(session))
    service = PredictService(factory, cast(Any, runner), project.blobs, Path("acts"))
    assert service.launch(request) == "act-1"
    return runner


@pytest.mark.parametrize(
    ("task", "slot"),
    [("detection", "detect"), ("classification", "classify"), ("semantic_segmentation", "segment_semantic")],
)
def test_launch_runs_the_implicit_graph_of_the_model_task(
    session: Session, project: SimpleNamespace, task: str, slot: str
) -> None:
    """The implicit graph runs on the upstream items; the model, graph and dropped classes are pinned."""
    model_id = add_model(session, project.project_id, task, ["Person", "dog", "CAR"])
    runner = launch(session, project, request_for(project, session, {"model_id": model_id}))
    [call] = runner.calls
    run_input = call["large_input"]
    classes = {view.name: view.id for view in ClassCatalog().list_classes(session, project.project_id)}
    [node] = [node for node in run_input["workflow"]["nodes"] if node["id"] == slot]
    assert node["class_set"] == [classes["person"], None, classes["car"]]
    assert [entry["item_id"] for entry in run_input["items"]] == project.ids
    assert (call["kind"], call["project_id"]) == (WORKFLOW_RUN_KIND, project.project_id)
    model = session.get_one(ModelRecord, model_id)
    assert call["params"] == {
        "model": {"id": model_id, "sha256": model.version},
        "graph": {"mode": "implicit", "number": None, "hash": run_input["workflow_hash"]},
        "dropped_classes": ["dog"],
        "workflow_version": None,
        "workflow_hash": run_input["workflow_hash"],
        "item_count": 3,
        BLOCK_RUN_PARAM: "run-1",
    }


def test_a_saved_item_graph_is_pinned_and_needs_an_output_block(
    session: Session, project: SimpleNamespace
) -> None:
    """``number = None`` runs the latest version and pins its number; a version without Output is refused."""
    model_id = add_model(session, project.project_id, "zero_shot_detection", ["person"])
    latest, _ = WorkflowVersionService().save(session, project.project_id, OUTPUT_ONLY)
    runner = launch(
        session, project, request_for(project, session, {"model_id": model_id, "graph": {"mode": "version"}})
    )
    graph = runner.calls[0]["params"]["graph"]
    assert graph == {"mode": "version", "number": latest.number, "hash": latest.content_hash}
    with pytest.raises(AppError) as refused:
        launch(
            session,
            project,
            request_for(project, session, {"model_id": model_id, "graph": {"mode": "version", "number": 1}}),
        )
    assert (refused.value.code, refused.value.params) == ("prediction_no_output", {"version_number": 1})


def test_a_saved_item_graph_runs_without_a_model(session: Session, project: SimpleNamespace) -> None:
    """A saved item graph names its own models, so the run needs none and pins ``model = None``."""
    WorkflowVersionService().save(session, project.project_id, OUTPUT_ONLY)
    runner = launch(session, project, request_for(project, session, {"graph": {"mode": "version"}}))
    assert runner.calls[0]["params"]["model"] is None


@pytest.mark.parametrize(
    ("model", "params", "upstream", "code"),
    [
        (None, {}, True, "predict_no_model"),
        ("unlinked", {}, True, "predict_no_model"),
        ("unlinked", {"graph": {"mode": "version"}}, True, "predict_no_model"),
        ("zero_shot", {}, True, "predict_needs_graph"),
        ("no_match", {}, True, "predict_no_class_match"),
        ("detector", {}, False, "input_not_ready"),
        ("detector", {"scope": "chosen"}, True, "validation_error"),
    ],
)
def test_a_run_that_cannot_start_is_refused_with_its_code(
    session: Session,
    project: SimpleNamespace,
    model: str | None,
    params: dict[str, Any],
    upstream: bool,
    code: str,
) -> None:
    """Each refusal names its code; nothing is submitted."""
    models = {
        "unlinked": ("detection", ["person"], False),
        "zero_shot": ("zero_shot_detection", ["person"], True),
        "no_match": ("detection", ["cat"], True),
        "detector": ("detection", ["person"], True),
    }
    model_id = None
    if model is not None:
        task, names, linked = models[model]
        model_id = add_model(session, project.project_id, task, names, linked=linked)
    request = request_for(project, session, {"model_id": model_id, **params}, upstream=upstream)
    with pytest.raises(AppError) as refused:
        launch(session, project, request)
    assert refused.value.code == code


def test_check_resolves_the_run_and_counts_items_only_when_upstream_is_ready(
    session: Session, project: SimpleNamespace
) -> None:
    """A run fed by the plan skips the item count; a missing model is refused; nothing is submitted."""
    runner = RecordingRunner()
    service = PredictService(
        cast(Any, lambda: nullcontext(session)), cast(Any, runner), project.blobs, Path("a")
    )
    model_id = add_model(session, project.project_id, "detection", ["person"])
    service.check(request_for(project, session, {"model_id": model_id}), upstream_ready=True)
    service.check(request_for(project, session, {"model_id": model_id}, upstream=False), upstream_ready=False)
    with pytest.raises(AppError) as refused:
        service.check(
            request_for(project, session, {"model_id": model_id}, upstream=False), upstream_ready=True
        )
    assert refused.value.code == "input_not_ready"
    with pytest.raises(AppError) as refused:
        service.check(request_for(project, session, {}), upstream_ready=False)
    assert refused.value.code == "predict_no_model" and runner.calls == []


def test_more_items_than_the_cap_are_refused_with_the_count_and_the_limit(
    session: Session, project: SimpleNamespace, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Above the cap the run is refused before any item is read."""
    monkeypatch.setattr(predict_service, "MAX_ITEMS_PER_RUN", 2)
    model_id = add_model(session, project.project_id, "detection", ["person"])
    with pytest.raises(AppError) as refused:
        launch(session, project, request_for(project, session, {"model_id": model_id}))
    assert (refused.value.code, refused.value.params) == ("predict_too_many_items", {"count": 3, "limit": 2})


def test_collect_gives_the_pinned_summary_and_the_results_folder(project: SimpleNamespace) -> None:
    """The outputs carry the activity id, pinned values and worker counts; the results are the artifact."""
    service = PredictService(cast(Any, None), cast(Any, None), project.blobs, Path("acts"))
    activity = {
        "id": "act-1",
        "params": {"model": {"id": "m"}, "graph": {"mode": "implicit"}, "item_count": 3, "block_run_id": "r"},
        "result": {"items": 3, "done": 2, "failed": 1, "results": RESULTS_DIR},
    }
    outcome = service.collect(request_for_collect(project), activity)
    assert outcome.outputs == {
        "activity_id": "act-1",
        "summary": {
            "model": {"id": "m"},
            "graph": {"mode": "implicit"},
            "item_count": 3,
            "items": 3,
            "done": 2,
            "failed": 1,
        },
    }
    assert outcome.output_paths == (Path("acts") / "act-1" / RESULTS_DIR,)


def request_for_collect(project: SimpleNamespace) -> LaunchRequest:
    """Build a request without inputs, as ``collect`` receives it.

    Args:
        project: The project fixture.

    Returns:
        The request.
    """
    return LaunchRequest(project.project_id, "run-1", "predict_1", "predict", 1, {})
