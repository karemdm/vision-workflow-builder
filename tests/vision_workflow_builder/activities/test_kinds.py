"""Tests for vision_workflow_builder.activities.kinds."""

import pytest

from vision_workflow_builder.activities.errors import ActivityError, ActivityErrorCode
from vision_workflow_builder.activities.kinds import (
    DATA_IMPORT,
    DATA_IMPORT_KIND,
    DEBUG_SLEEP,
    DEBUG_SLEEP_KIND,
    WORKFLOW_RUN,
    WORKFLOW_RUN_KIND,
    WORKFLOW_TEST,
    WORKFLOW_TEST_KIND,
    KindRegistry,
    WorkerKind,
)
from vision_workflow_builder.activities.models import ResumeLevel
from vision_workflow_builder.activities.queues import ActivityNeeds


def test_builtin_kinds_are_registered() -> None:
    """The debug worker is available by default and runs as a module."""
    registry = KindRegistry()
    assert registry.names() == [DATA_IMPORT_KIND, DEBUG_SLEEP_KIND, WORKFLOW_RUN_KIND, WORKFLOW_TEST_KIND]
    assert registry.get(DEBUG_SLEEP_KIND) is DEBUG_SLEEP
    assert DEBUG_SLEEP.entry == ("-m", "vision_workflow_builder.workers.debug_sleep")


def test_import_kind_runs_in_the_io_queue_and_is_not_resumable() -> None:
    """Imports share the single I/O queue and restart from scratch after an interruption."""
    assert DATA_IMPORT.entry == ("-m", "vision_workflow_builder.workers.import_data")
    assert DATA_IMPORT.needs is ActivityNeeds.IO
    assert DATA_IMPORT.resumable is ResumeLevel.NO


def test_workflow_run_kind_runs_in_the_cpu_queue_and_resumes_exactly() -> None:
    """Workflow runs take the compute queue (``cpu``) and keep finished items after an interruption."""
    assert WORKFLOW_RUN.entry == ("-m", "vision_workflow_builder.workers.run_workflow")
    assert WORKFLOW_RUN.needs is ActivityNeeds.COMPUTE
    assert WORKFLOW_RUN.resumable is ResumeLevel.EXACT


def test_workflow_test_kind_runs_the_same_worker_without_resuming() -> None:
    """A test on a sample runs the workflow worker in the compute queue and starts over when interrupted."""
    assert WORKFLOW_TEST.entry == WORKFLOW_RUN.entry
    assert WORKFLOW_TEST.needs is ActivityNeeds.COMPUTE
    assert WORKFLOW_TEST.resumable is ResumeLevel.NO


def test_register_replaces_and_unknown_is_refused() -> None:
    """Registering a name again replaces it; an unknown name raises ``UNKNOWN_KIND``."""
    registry = KindRegistry(())
    registry.register(WorkerKind("train", ("-m", "a"), ActivityNeeds.COMPUTE))
    replacement = WorkerKind("train", ("-m", "b"), ActivityNeeds.COMPUTE, supports_gpu=True)
    registry.register(replacement)
    assert registry.get("train") is replacement
    with pytest.raises(ActivityError) as raised:
        registry.get("nope")
    assert raised.value.code is ActivityErrorCode.UNKNOWN_KIND
