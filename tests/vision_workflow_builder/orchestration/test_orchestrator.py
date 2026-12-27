"""Tests for vision_workflow_builder.orchestration.orchestrator, with a fake block service as the runner."""

import threading
from collections.abc import Iterator, Mapping, Sequence
from dataclasses import dataclass, field
from functools import partial
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import Engine, select
from sqlalchemy.orm import Session, sessionmaker
from tests.vision_workflow_builder.conftest import FakeClock
from tests.vision_workflow_builder.orchestration.test_live_events import RecordingSink
from tests.vision_workflow_builder.orchestration.test_reconcile import activity_row, add_activity
from tests.vision_workflow_builder.storage.test_project_tables import add_project
from tests.vision_workflow_builder.storage.test_run_tables import block_run, insert, pipeline_run

from vision_workflow_builder.activities.models import ActivityStatus
from vision_workflow_builder.core.errors import INTERNAL_ERROR, AppError
from vision_workflow_builder.orchestration.event_sink import ActivityUpdate, TerminalEvent
from vision_workflow_builder.orchestration.orchestrator import (
    BLOCK_NOT_RUNNABLE,
    INPUT_NOT_READY,
    ORPHANED,
    UPSTREAM_CANCELLED,
    UPSTREAM_FAILED,
    Orchestrator,
    activity_error,
    blocked_error,
    run_error,
)
from vision_workflow_builder.orchestration.reconcile import ReconcileAction
from vision_workflow_builder.orchestration.run_files import write_run_input
from vision_workflow_builder.pipeline.launch import BLOCK_RUN_PARAM, BlockOutcome, LaunchRequest
from vision_workflow_builder.pipeline.run_states import INTERRUPTED
from vision_workflow_builder.storage.engine import create_session_factory, create_workspace_engine, sqlite_url
from vision_workflow_builder.storage.migrate import upgrade
from vision_workflow_builder.storage.run_tables import Artifact, BlockRun, BlockRunInput, PipelineRun
from vision_workflow_builder.storage.writer import WriterClosedError, WriterQueue

PROJECT = "p-P"
RUN = "r1"


@dataclass
class FakeService:
    """A block service that submits nothing real: it names an activity after the run and records calls.

    Attributes:
        launched: Requests received by ``launch``, in order.
        refusals: Block run id mapped to the exception ``launch`` raises for it.
        collect_error: Raised by ``collect`` when set.
        gate: ``collect`` waits for it when set.
        on_launch: Called with the request before ``launch`` returns, when set.
        workspace: Folder of the fake activity results.
    """

    workspace: Path
    launched: list[LaunchRequest] = field(default_factory=list)
    refusals: dict[str, Exception] = field(default_factory=dict)
    collect_error: Exception | None = None
    gate: threading.Event | None = None
    on_launch: Any = None

    def launch(self, request: LaunchRequest) -> str:
        """Record the request and name its activity.

        Args:
            request: The run to start.

        Returns:
            ``a-<block run id>``.

        Raises:
            Exception: The refusal configured for the run.
        """
        refusal = self.refusals.get(request.block_run_id)
        if refusal is not None:
            raise refusal
        self.launched.append(request)
        if self.on_launch is not None:
            self.on_launch(request)
        return f"a-{request.block_run_id}"

    def collect(self, request: LaunchRequest, activity: Mapping[str, Any]) -> BlockOutcome:
        """Report the result of the activity as outputs, with its results folder as an output artifact.

        Args:
            request: The run.
            activity: The done activity.

        Returns:
            The outcome.

        Raises:
            Exception: The configured collect error.
        """
        if self.gate is not None:
            self.gate.wait(10)
        if self.collect_error is not None:
            raise self.collect_error
        results = self.workspace / "activities" / str(activity["id"]) / "results"
        results.mkdir(parents=True, exist_ok=True)
        (results / "r.json").write_text("{}", encoding="utf-8")
        return BlockOutcome(dict(activity.get("result") or {}), (results,))


@dataclass
class Env:
    """A started orchestrator on a migrated database, with its fake service and runner.

    Attributes:
        orchestrator: The orchestrator under test.
        factory: Opens sessions.
        writer: The single writer.
        service: The fake block service of ``import_data`` and ``predict``.
        cancelled: Activities the orchestrator asked the runner to cancel.
        workspace: Workspace folder.
        clock: Fake clock for row times.
        events: Live events the orchestrator published.
    """

    orchestrator: Orchestrator
    factory: sessionmaker[Session]
    writer: WriterQueue
    service: FakeService
    cancelled: list[str]
    workspace: Path
    clock: FakeClock
    events: RecordingSink


class FakeRunner:
    """Records cancel requests; an id starting with ``ended`` is refused like a finished activity."""

    def __init__(self, cancelled: list[str]) -> None:
        """Keep the list to fill.

        Args:
            cancelled: Where cancelled ids go.
        """
        self.cancelled = cancelled

    def cancel(self, activity_id: str) -> None:
        """Record a cancel request.

        Args:
            activity_id: The activity.

        Raises:
            AppError: For an activity that already ended.
        """
        if activity_id.startswith("ended"):
            raise AppError("activity_invalid_transition")
        self.cancelled.append(activity_id)


@pytest.fixture
def engine(tmp_path: Path) -> Iterator[Engine]:
    """Open an engine on a migrated workspace database.

    Args:
        tmp_path: Temporary folder.

    Yields:
        The engine; disposed afterwards.
    """
    path = tmp_path / "workspace.db"
    upgrade(sqlite_url(path))
    opened = create_workspace_engine(path)
    yield opened
    opened.dispose()


@pytest.fixture
def env(engine: Engine, tmp_path: Path, clock: FakeClock) -> Iterator[Env]:
    """Start a writer and an orchestrator with the fake service, on a project with pipeline run ``r1``.

    Args:
        engine: Engine on a migrated database.
        tmp_path: Temporary folder (the workspace).
        clock: Fake clock.

    Yields:
        The environment; the orchestrator and the writer are stopped afterwards.
    """
    factory = create_session_factory(engine)
    writer = WriterQueue(factory)
    writer.start()
    service = FakeService(tmp_path)
    cancelled: list[str] = []
    services = {"import_data": service, "predict": service}
    events = RecordingSink()
    orchestrator = Orchestrator(factory, writer, tmp_path, services, FakeRunner(cancelled).cancel, events)
    with factory() as session:
        add_project(session, clock)
        insert(session, pipeline_run(PROJECT, clock))
        session.commit()
    orchestrator.start()
    yield Env(orchestrator, factory, writer, service, cancelled, tmp_path, clock, events)
    orchestrator.stop(10)
    writer.shutdown()


def add_runs(env: Env, *specs: tuple[str, str, Sequence[str]], **changes: Any) -> None:
    """Insert block runs of pipeline run ``r1`` with their inputs.

    Args:
        env: Test environment.
        *specs: ``(run id, state, upstream run ids)``; the block id is ``n-<run id>``.
        **changes: Columns set on every run.
    """
    with env.factory() as session:
        for run_id, state, _upstream in specs:
            values = {"id": run_id, "block_id": f"n-{run_id}", "state": state, "pipeline_run_id": RUN}
            insert(session, block_run(PROJECT, env.clock, **(values | changes)))
        for run_id, _state, upstream in specs:
            for upstream_id in upstream:
                insert(
                    session,
                    BlockRunInput(block_run_id=run_id, port="images", upstream_block_run_id=upstream_id),
                )
        session.commit()


def runs(env: Env) -> dict[str, BlockRun]:
    """Read every block run.

    Args:
        env: Test environment.

    Returns:
        Rows by id.
    """
    with env.factory() as session:
        return {row.id: row for row in session.scalars(select(BlockRun))}


def states(env: Env) -> dict[str, str]:
    """Read the state of every block run.

    Args:
        env: Test environment.

    Returns:
        States by run id.
    """
    return {run_id: row.state for run_id, row in runs(env).items()}


def error_codes(env: Env) -> dict[str, str | None]:
    """Read the error code of every block run.

    Args:
        env: Test environment.

    Returns:
        Codes by run id, ``None`` without an error.
    """
    return {run_id: (row.error or {}).get("code") for run_id, row in runs(env).items()}


def pipeline_state(env: Env) -> str:
    """Read the state of pipeline run ``r1``.

    Args:
        env: Test environment.

    Returns:
        Its state.
    """
    with env.factory() as session:
        run = session.get(PipelineRun, RUN)
        assert run is not None
        return run.state


def ended(run_id: str, status: ActivityStatus, *, linked: bool = True, **fields: Any) -> TerminalEvent:
    """Build the terminal event of the activity ``a-<run id>``.

    Args:
        run_id: Block run the activity was submitted for.
        status: Final status.
        linked: Whether its params carry the block run id.
        **fields: Other activity fields (``result``, ``error``).

    Returns:
        The event.
    """
    activity_id = f"a-{run_id}"
    params = {BLOCK_RUN_PARAM: run_id} if linked else {}
    payload = {"id": activity_id, "status": status.value, "params": params, **fields}
    return TerminalEvent(activity_id, status, payload)


def finish(env: Env, run_id: str, status: ActivityStatus = ActivityStatus.DONE, **fields: Any) -> list[str]:
    """Deliver the end of a run's activity and wait for it to be handled.

    Args:
        env: Test environment.
        run_id: Block run.
        status: Final status of its activity.
        **fields: Other activity fields.

    Returns:
        The runs it released.
    """
    return env.orchestrator.notify(ended(run_id, status, **fields)).result(10)


def launched(env: Env) -> list[str]:
    """List the block runs submitted so far.

    Args:
        env: Test environment.

    Returns:
        Run ids in submit order.
    """
    return [request.block_run_id for request in env.service.launched]


def test_fan_in_starts_a_run_only_when_every_upstream_run_is_done(env: Env) -> None:
    """Two imports feed a predict: it waits for both, gets both outputs, then releases its own downstream.

    Releasing a run seals the fingerprints of its upstream runs on its input rows.
    """
    add_runs(
        env,
        ("A", "queued", ()),
        ("B", "queued", ()),
        ("C", "waiting_deps", ("A", "B")),
        ("D", "waiting_deps", ("C",)),
        fingerprint="f" * 64,
    )
    with env.factory() as session:
        write_run_input(session, env.workspace, session.get_one(BlockRun, "C"), {"params": {"model": "m"}})
        session.commit()
    assert env.orchestrator.release(RUN).result(10) == ["A", "B"]
    assert runs(env)["A"].activity_id == "a-A"
    assert finish(env, "A", result={"task_ids": ["t1"]}) == []
    assert states(env)["C"] == "waiting_deps"
    assert finish(env, "B", result={"task_ids": ["t2"]}) == ["C"]
    request = env.service.launched[-1]
    assert request.run_input == {"params": {"model": "m"}}
    assert [(up.block_run_id, up.outputs) for up in request.upstream] == [
        ("A", {"task_ids": ["t1"]}),
        ("B", {"task_ids": ["t2"]}),
    ]
    assert states(env)["C"] == "queued" and runs(env)["C"].activity_id == "a-C"
    assert pipeline_state(env) == "running"
    with env.factory() as session:
        sealed = session.scalars(
            select(BlockRunInput.upstream_fingerprint).where(BlockRunInput.block_run_id == "C")
        ).all()
    assert sealed == ["f" * 64, "f" * 64]
    assert finish(env, "C", result={"summary": {"items": 2}}) == ["D"]
    finish(env, "D")
    done = runs(env)
    assert {row.state for row in done.values()} == {"done"}
    assert done["C"].outputs == {"summary": {"items": 2}} and done["C"].finished_at is not None
    assert done["C"].bytes_output == 2
    with env.factory() as session:
        artifact = session.scalars(
            select(Artifact).where(Artifact.block_run_id == "C", Artifact.role == "output")
        ).one()
    assert artifact.location == "activity" and artifact.path == "activities/a-C/results"
    assert pipeline_state(env) == "done"
    assert launched(env) == ["A", "B", "C", "D"]


def test_failure_stops_only_its_downstream_part(env: Env) -> None:
    """A failed import cancels the predicts after it; the other branch runs; the pipeline is partly failed."""
    add_runs(
        env,
        ("A", "queued", ()),
        ("B", "queued", ()),
        ("C", "waiting_deps", ("A", "B")),
        ("D", "waiting_deps", ("C",)),
        ("E", "waiting_deps", ("B",)),
    )
    env.orchestrator.release(RUN).result(10)
    failure = {"code": "worker_crashed", "message": "crashed", "params": {"exit_code": 3}}
    assert finish(env, "A", ActivityStatus.FAILED, error=failure) == []
    after = runs(env)
    assert after["A"].error == run_error("worker_crashed", {"exit_code": 3}, "crashed")
    assert {run_id: after[run_id].state for run_id in "CD"} == {"C": "cancelled", "D": "cancelled"}
    assert after["D"].error == run_error(UPSTREAM_FAILED, {"block_id": "n-A"})
    assert finish(env, "B") == ["E"]
    finish(env, "E")
    assert states(env) == {"A": "failed", "B": "done", "C": "cancelled", "D": "cancelled", "E": "done"}
    assert pipeline_state(env) == "partly_failed"


def test_stop_cancels_waiting_runs_and_asks_the_runner_for_the_others(env: Env) -> None:
    """Stop ends waiting runs at once without an error; running ones end through their cancelled event."""
    add_runs(env, ("A", "queued", ()), ("B", "waiting_deps", ("A",)), ("C", "waiting_deps", ("B",)))
    env.orchestrator.release(RUN).result(10)
    assert env.orchestrator.cancel_pipeline_run(RUN).result(10) == ["a-A"]
    assert env.cancelled == ["a-A"]
    assert states(env) == {"A": "queued", "B": "cancelled", "C": "cancelled"}
    assert error_codes(env) == {"A": None, "B": None, "C": None}
    assert pipeline_state(env) == "running"
    finish(env, "A", ActivityStatus.CANCELLED)
    assert states(env)["A"] == "cancelled" and runs(env)["A"].error is None
    assert pipeline_state(env) == "cancelled"
    with env.factory() as session:
        stopped = session.get(PipelineRun, RUN)
        assert stopped is not None and stopped.stop_requested_at is not None
    assert env.orchestrator.cancel_pipeline_run(RUN).result(10) == []


def test_activity_progress_publishes_a_running_block_run_update(env: Env) -> None:
    """Progress of a live run's activity publishes ``running``; other activities publish nothing."""
    add_runs(env, ("A", "queued", ()), activity_id="a-A")
    assert env.orchestrator.notify_update(ActivityUpdate("a-A", {"progress": 0.5})).result(10) is True
    assert env.orchestrator.notify_update(ActivityUpdate("other", {})).result(10) is False
    ((event_type, data),) = env.events.events
    assert (event_type, data["block_run_id"], data["state"], data["progress"]) == (
        "block_run.updated",
        "A",
        "running",
        0.5,
    )


def test_cancel_of_one_waiting_run_stops_its_downstream(env: Env) -> None:
    """Cancelling one waiting run names it on the runs after it; finished runs and activities are skipped."""
    add_runs(env, ("X", "running", ()), activity_id="ended-X")
    add_runs(env, ("A", "done", ()), ("B", "waiting_deps", ("X",)), ("C", "waiting_deps", ("B",)))
    assert env.orchestrator.cancel_block_run("B").result(10) == []
    assert env.orchestrator.cancel_block_run("A").result(10) == []
    assert env.orchestrator.cancel_block_run("X").result(10) == ["ended-X"]
    assert states(env) == {"A": "done", "B": "cancelled", "C": "cancelled", "X": "running"}
    assert runs(env)["C"].error == run_error(UPSTREAM_CANCELLED, {"block_id": "n-B"})
    assert env.cancelled == []


def test_restart_replays_missed_ends(env: Env) -> None:
    """Reconcile applies missed ends, releases waiting runs, leaves live activities, fails lost ones."""
    with env.factory() as session:
        add_activity(
            session, activity_row("a-A", env.clock(), ActivityStatus.DONE, result={"task_ids": ["t"]})
        )
        add_activity(session, activity_row("a-B", env.clock(), ActivityStatus.INTERRUPTED))
        add_activity(session, activity_row("a-L", env.clock(), ActivityStatus.RUNNING))
        session.commit()
    add_runs(env, ("A", "queued", ()), ("C", "waiting_deps", ("A",)))
    add_runs(env, ("B", "running", ()), activity_id="a-B")
    add_runs(env, ("L", "running", ()), activity_id="a-L")
    add_runs(env, ("G", "queued", ()), activity_id="a-gone")
    add_runs(env, ("P", "done", ()), ("W", "waiting_deps", ("P",)))
    with env.factory() as session:
        session.get_one(BlockRun, "A").activity_id = "a-A"
        session.commit()
    steps = env.orchestrator.reconcile().result(10)
    assert {step.block_run_id: step.action for step in steps}["G"] == ReconcileAction.ORPHAN
    after = runs(env)
    assert after["A"].state == "done" and after["A"].outputs == {"task_ids": ["t"]}
    assert launched(env) == ["C", "W"] and after["C"].activity_id == "a-C"
    assert (after["B"].state, (after["B"].error or {})["code"]) == ("failed", INTERRUPTED)
    assert after["L"].state == "running"
    assert (after["G"].state, (after["G"].error or {})["code"]) == ("failed", ORPHANED)
    env.orchestrator.reconcile().result(10)
    assert launched(env) == ["C", "W"] and runs(env)["A"].state == "done"


def test_restart_relinks_orphans_and_submits_the_rest(env: Env) -> None:
    """A run whose activity id was never stored is linked by its params, else submitted again or orphaned."""
    with env.factory() as session:
        add_activity(session, activity_row("a-R", env.clock(), ActivityStatus.WAITING, block_run_id="R"))
        add_activity(session, activity_row("a-D", env.clock(), ActivityStatus.DONE, block_run_id="D"))
        session.commit()
    add_runs(
        env,
        ("R", "queued", ()),
        ("D", "queued", ()),
        ("N", "queued", ("D",)),
        ("F", "failed", ()),
        ("O", "queued", ("F",)),
        ("X", "queued", ()),
    )
    env.service.refusals["X"] = RuntimeError("disk full")
    env.orchestrator.reconcile().result(10)
    after = runs(env)
    assert (after["R"].state, after["R"].activity_id) == ("queued", "a-R")
    assert (after["D"].state, after["D"].activity_id) == ("done", "a-D")
    assert after["N"].activity_id == "a-N" and launched(env) == ["N"]
    assert error_codes(env)["O"] == ORPHANED and error_codes(env)["X"] == ORPHANED
    assert pipeline_state(env) == "running"


@pytest.mark.parametrize(
    ("block_type", "refusal", "code"),
    [
        ("train", None, BLOCK_NOT_RUNNABLE),
        ("import_data", AppError("predict_no_model", {"block_id": "n-A"}, "no model"), "predict_no_model"),
        ("import_data", RuntimeError("boom"), INTERNAL_ERROR),
    ],
)
def test_a_run_that_cannot_be_submitted_fails_and_stops_its_downstream(
    env: Env, block_type: str, refusal: Exception | None, code: str
) -> None:
    """A missing service, a refusal or a crash of the service fails the run with a code."""
    add_runs(env, ("A", "queued", ()), block_type=block_type)
    add_runs(env, ("B", "waiting_deps", ("A",)))
    if refusal is not None:
        env.service.refusals["A"] = refusal
    assert env.orchestrator.release(RUN).result(10) == []
    assert states(env) == {"A": "failed", "B": "cancelled"}
    assert error_codes(env) == {"A": code, "B": UPSTREAM_FAILED}
    assert pipeline_state(env) == "failed"


def test_a_waiting_run_whose_upstream_row_is_gone_does_not_run(env: Env) -> None:
    """An input without its upstream run cannot resolve."""
    add_runs(env, ("B", "waiting_deps", ()))
    with env.factory() as session:
        insert(session, BlockRunInput(block_run_id="B", port="images", upstream_block_run_id=None))
        session.commit()
    env.orchestrator.release(RUN).result(10)
    assert (states(env)["B"], error_codes(env)["B"]) == ("cancelled", INPUT_NOT_READY)


@pytest.mark.parametrize(
    ("error", "code"),
    [(AppError("prediction_no_output"), "prediction_no_output"), (ValueError("bad json"), INTERNAL_ERROR)],
)
def test_outputs_that_cannot_be_read_fail_the_run(env: Env, error: Exception, code: str) -> None:
    """A done activity whose result the service cannot read fails its run."""
    add_runs(env, ("A", "queued", ()))
    env.orchestrator.release(RUN).result(10)
    env.service.collect_error = error
    finish(env, "A")
    assert (states(env)["A"], error_codes(env)["A"]) == ("failed", code)


def test_events_of_other_activities_and_replayed_ends_change_nothing(env: Env) -> None:
    """Unknown activities, action rows, other activities of a run and a second end are ignored."""
    add_runs(env, ("A", "queued", ()))
    add_runs(env, ("act", "queued", ()), kind="action", action="export", block_id=None, activity_id="a-act")
    env.orchestrator.release(RUN).result(10)
    assert env.orchestrator.notify(ended("nobody", ActivityStatus.DONE, linked=False)).result(10) == []
    assert finish(env, "act") == []
    stale = TerminalEvent("a-old", ActivityStatus.DONE, {"id": "a-old", "params": {BLOCK_RUN_PARAM: "A"}})
    assert env.orchestrator.notify(stale).result(10) == []
    assert env.orchestrator.notify(ended("A", ActivityStatus.FAILED, linked=False)).result(10) == []
    assert finish(env, "A") == []
    assert states(env) == {"A": "failed", "act": "queued"}


def test_a_run_without_service_keeps_empty_outputs(env: Env) -> None:
    """The end of a run whose block has no service yet is applied without outputs."""
    add_runs(env, ("T", "running", ()), block_type="train", activity_id="a-T")
    finish(env, "T", result={"ignored": True})
    assert (states(env)["T"], runs(env)["T"].outputs) == ("done", {})


def mark_cancelled(session: Session, block_run_id: str) -> None:
    """Cancel a run directly (writer task), as a concurrent request would.

    Args:
        session: Write session.
        block_run_id: The run.
    """
    session.get_one(BlockRun, block_run_id).state = "cancelled"


def cancel_through_writer(writer: WriterQueue, request: LaunchRequest) -> None:
    """Cancel the run being submitted through the writer, before its service returns.

    Args:
        writer: The single writer.
        request: The run being submitted.
    """
    writer.submit(partial(mark_cancelled, block_run_id=request.block_run_id)).result(10)


def test_an_activity_submitted_for_a_run_that_moved_on_is_cancelled(env: Env) -> None:
    """When the run was cancelled while its service submitted, the new activity is cancelled."""
    add_runs(env, ("A", "queued", ()))
    env.service.on_launch = partial(cancel_through_writer, env.writer)
    assert env.orchestrator.release(RUN).result(10) == []
    assert env.cancelled == ["a-A"] and runs(env)["A"].activity_id is None


def test_stop_finishes_queued_jobs_without_submitting(env: Env) -> None:
    """An end handled while stopping releases the downstream run but leaves it queued for reconcile."""
    add_runs(env, ("A", "queued", ()), ("B", "waiting_deps", ("A",)))
    env.orchestrator.release(RUN).result(10)
    env.service.gate = threading.Event()
    handled = env.orchestrator.notify(ended("A", ActivityStatus.DONE))
    stopper = threading.Thread(target=env.orchestrator.stop, args=(10,))
    stopper.start()
    while not env.orchestrator.stopping:
        threading.Event().wait(0.01)
    env.service.gate.set()
    stopper.join(10)
    assert handled.result(10) == ["B"]
    assert (states(env)["B"], runs(env)["B"].activity_id) == ("queued", None)
    assert launched(env) == ["A"]
    env.orchestrator.stop()


def test_a_failing_job_is_reported_and_the_loop_goes_on(env: Env, caplog: pytest.LogCaptureFixture) -> None:
    """A job that raises sets its future's exception and is logged; the next job still runs."""
    env.writer.shutdown()
    failed = env.orchestrator.release(RUN)
    with pytest.raises(WriterClosedError):
        failed.result(10)
    assert env.orchestrator.flush().result(10) is None
    assert "orchestrator job failed" in caplog.text


@pytest.mark.parametrize(
    ("activity", "expected"),
    [
        (
            {"error": {"code": "worker_crashed", "message": "m", "params": "bad"}},
            run_error("worker_crashed", {}, "m"),
        ),
        ({"error": "text"}, run_error("worker_error", {}, "worker_error")),
        ({}, run_error("worker_error", {}, "worker_error")),
    ],
)
def test_activity_error_falls_back_to_worker_error(
    activity: dict[str, Any], expected: dict[str, Any]
) -> None:
    """An activity error without a code, or with params that are not a mapping, is still stored coded."""
    assert activity_error(activity) == expected


def test_blocked_error_names_why_a_run_did_not_run(clock: FakeClock) -> None:
    """A removed output or a missing row gives ``input_not_ready``; unknown codes keep the code as message."""
    removed = block_run(PROJECT, clock, state="output_removed")
    assert blocked_error(removed) == run_error(INPUT_NOT_READY, {"block_id": "n1"})
    assert blocked_error(None)["code"] == INPUT_NOT_READY
    assert run_error("custom")["message"] == "custom"


def test_stop_before_start_does_nothing(engine: Engine, tmp_path: Path) -> None:
    """An orchestrator that never started stops at once."""
    factory = create_session_factory(engine)
    orchestrator = Orchestrator(factory, WriterQueue(factory), tmp_path, {}, FakeRunner([]).cancel)
    orchestrator.stop()
    assert not orchestrator.stopping
