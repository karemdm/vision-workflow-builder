"""Tests for vision_workflow_builder.blocks.import_data.service."""

from pathlib import Path
from types import SimpleNamespace
from typing import Any, cast

import pytest
from tests.vision_workflow_builder.media.conftest import write_image

from vision_workflow_builder.activities.kinds import DATA_IMPORT_KIND
from vision_workflow_builder.activities.models import ActivityStatus
from vision_workflow_builder.activities.runner import ActivityRunner
from vision_workflow_builder.blocks.import_data.service import (
    IMPORT_NO_SOURCE,
    IMPORT_RESULT_MISSING,
    IMPORT_TASK_BUSY,
    ImportBlockService,
)
from vision_workflow_builder.core.errors import AppError
from vision_workflow_builder.pipeline.launch import BLOCK_RUN_PARAM, BlockOutcome, LaunchRequest
from vision_workflow_builder.tasks.import_apply import TARGET_TASK_PARAM
from vision_workflow_builder.tasks.importing import PREDICT_ONLY_PARAM


class FakeRunner:
    """Records submissions and answers with an activity named ``a1``."""

    def __init__(self, unfinished: list[SimpleNamespace] | None = None) -> None:
        """Start with no submissions.

        Args:
            unfinished: The activities that have not finished (what the scheduler lists).
        """
        self.calls: list[tuple[str, dict[str, Any], str | None]] = []
        self.unfinished = unfinished or []
        self.scheduler = SimpleNamespace(list_activities=self.list_activities)

    def list_activities(self, *, statuses: Any) -> list[SimpleNamespace]:
        """Answer the unfinished activities, after checking only unfinished states were asked for.

        Args:
            statuses: The states asked for.

        Returns:
            The unfinished activities.
        """
        assert ActivityStatus.DONE not in statuses and ActivityStatus.WAITING in statuses
        return self.unfinished

    def submit(
        self, kind: str, params: dict[str, Any], *, project_id: str, priority: object
    ) -> SimpleNamespace:
        """Record a submission.

        Args:
            kind: Activity kind.
            params: Activity parameters.
            project_id: Project.
            priority: Priority (ignored).

        Returns:
            A stand-in activity with an ``id``.
        """
        self.calls.append((kind, params, project_id))
        return SimpleNamespace(id="a1")


def request(run_input: dict[str, Any]) -> LaunchRequest:
    """Build the request the orchestrator would pass for an Import run.

    Args:
        run_input: The run's ``input/input.json``.

    Returns:
        The request of block run ``b1`` of project ``p1``.
    """
    return LaunchRequest("p1", "b1", "n1", "import_data", 1, run_input)


def service(runner: FakeRunner) -> ImportBlockService:
    """Build the service over a fake runner.

    Args:
        runner: The fake runner.

    Returns:
        The service.
    """
    return ImportBlockService(cast(ActivityRunner, runner))


@pytest.fixture
def folder(tmp_path: Path) -> Path:
    """Create a folder with one image.

    Args:
        tmp_path: Temporary folder.

    Returns:
        The folder.
    """
    path = tmp_path / "Holiday Photos"
    path.mkdir()
    write_image(path / "a.png")
    return path


def test_launch_imports_a_folder_into_a_task_named_after_it(folder: Path) -> None:
    """Default params: today's import of the folder, a new task with its name, linked to the block run."""
    runner = FakeRunner()
    activity_id = service(runner).launch(request({"params": {"source_path": str(folder)}}))
    assert activity_id == "a1"
    [(kind, params, project_id)] = runner.calls
    assert (kind, project_id, params[BLOCK_RUN_PARAM]) == (DATA_IMPORT_KIND, "p1", "b1")
    assert (params["path"], params["name"], params["job_size"]) == (
        str(folder.resolve()),
        "Holiday Photos",
        50,
    )
    assert (params["target_fps"], params["every_nth"], params["frame_format"]) == (1.0, None, "jpg")
    assert TARGET_TASK_PARAM not in params  # a new task names no target


@pytest.mark.parametrize(
    ("changes", "expected"),
    [
        ({}, {"name": "Clip One", "target_fps": 1.0, "every_nth": None}),
        ({"sampling": {"by": "time", "fps": 2.5}}, {"target_fps": 2.5, "every_nth": None}),
        ({"sampling": {"by": "every_nth", "n": 5}}, {"target_fps": 1.0, "every_nth": 5}),
        (
            {"target": {"mode": "new", "name": "Street"}, "job_size": 10, "frame_format": "png"},
            {"name": "Street", "job_size": 10, "frame_format": "png"},
        ),
        ({"predict_only": True}, {PREDICT_ONLY_PARAM: True}),
    ],
)
def test_launch_maps_the_params_of_a_video(
    tmp_path: Path, changes: dict[str, Any], expected: dict[str, Any]
) -> None:
    """Name, sampling, job size, frame format and prediction only reach the activity; a video names it."""
    video = tmp_path / "Clip One.MP4"
    video.write_bytes(b"")
    runner = FakeRunner()
    service(runner).launch(request({"params": {"source_path": str(video), **changes}}))
    params = runner.calls[0][1]
    assert {key: params[key] for key in expected} == expected


@pytest.mark.parametrize(
    ("run_input", "code", "field"),
    [
        ({}, IMPORT_NO_SOURCE, "source_path"),
        ({"params": {"adopted": True}}, IMPORT_NO_SOURCE, "source_path"),
        ({"params": {"source_path": "{folder}", "job_size": 0}}, "validation_error", "job_size"),
        (
            {"params": {"source_path": "{folder}", "sampling": {"by": "time"}, "x": 1}},
            "validation_error",
            "x",
        ),
        ({"params": {"source_path": "{folder}/missing"}}, "validation_error", "path"),
        ({"params": {"source_path": "{folder}/../other"}}, "path_unsafe", "path"),
    ],
)
def test_launch_refusals_submit_nothing(
    folder: Path, run_input: dict[str, Any], code: str, field: str
) -> None:
    """Bad params, a missing source and refused paths end the run with their code."""
    params = dict(run_input.get("params", {}))
    if "source_path" in params:
        params["source_path"] = params["source_path"].replace("{folder}", str(folder))
    runner = FakeRunner()
    with pytest.raises(AppError) as raised:
        service(runner).launch(request({**run_input, "params": params} if run_input else {}))
    assert (raised.value.code, raised.value.params["field"]) == (code, field)
    assert runner.calls == []


def test_check_refuses_a_run_without_a_source_before_it_is_accepted(folder: Path) -> None:
    """No source is ``input_not_ready``; other refusals are the launch ones; nothing is ever submitted."""
    runner = FakeRunner()
    checked = service(runner)
    checked.check(request({"params": {"source_path": str(folder)}}), upstream_ready=True)
    for params, code in (
        ({}, "input_not_ready"),
        ({"source_path": str(folder), "job_size": 0}, "validation_error"),
    ):
        with pytest.raises(AppError) as raised:
            checked.check(request({"params": params}), upstream_ready=True)
        assert raised.value.code == code
    assert runner.calls == []


def test_launch_into_an_existing_task_names_it_in_the_activity(folder: Path) -> None:
    """The target reaches the activity params; an import into another task does not block."""
    other = SimpleNamespace(kind=DATA_IMPORT_KIND, params={TARGET_TASK_PARAM: "t2", BLOCK_RUN_PARAM: "b9"})
    runner = FakeRunner([other])
    params = {"source_path": str(folder), "target": {"mode": "existing", "task_id": "t1"}}
    service(runner).launch(request({"params": params}))
    sent = runner.calls[0][1]
    assert (sent[TARGET_TASK_PARAM], sent["name"]) == ("t1", "Holiday Photos")


@pytest.mark.parametrize(
    ("busy", "refused"),
    [
        ({"kind": DATA_IMPORT_KIND, "params": {TARGET_TASK_PARAM: "t1", BLOCK_RUN_PARAM: "b9"}}, True),
        ({"kind": DATA_IMPORT_KIND, "params": {TARGET_TASK_PARAM: "t1", BLOCK_RUN_PARAM: "b1"}}, False),
        ({"kind": DATA_IMPORT_KIND, "params": {BLOCK_RUN_PARAM: "b9"}}, False),
        ({"kind": "workflow.run", "params": {TARGET_TASK_PARAM: "t1"}}, False),
    ],
)
def test_launch_into_a_task_is_refused_while_another_import_writes_it(
    folder: Path, busy: dict[str, Any], refused: bool
) -> None:
    """Another unfinished import into the same task refuses the run; own activity and other kinds do not."""
    runner = FakeRunner([SimpleNamespace(**busy)])
    params = {"source_path": str(folder), "target": {"mode": "existing", "task_id": "t1"}}
    if not refused:
        service(runner).launch(request({"params": params}))
        assert len(runner.calls) == 1
        return
    with pytest.raises(AppError) as raised:
        service(runner).launch(request({"params": params}))
    assert (raised.value.code, raised.value.params) == (IMPORT_TASK_BUSY, {"task_id": "t1"})
    assert runner.calls == []


def test_collect_maps_the_created_task_to_task_ids() -> None:
    """The task the finaliser created is the run's ``task_ids`` output; Import records no output file."""
    activity = {"id": "a1", "result": {"task_id": "a1", "items": 4, "jobs": 2}}
    outcome = service(FakeRunner()).collect(request({}), activity)
    assert outcome == BlockOutcome({"task_ids": ["a1"]})


@pytest.mark.parametrize("activity", [{}, {"result": None}, {"result": {"task_id": ""}}])
def test_collect_without_a_task_fails(activity: dict[str, Any]) -> None:
    """A done activity whose result names no task fails the run with ``import_result_missing``."""
    with pytest.raises(AppError) as raised:
        service(FakeRunner()).collect(request({}), activity)
    assert raised.value.code == IMPORT_RESULT_MISSING
