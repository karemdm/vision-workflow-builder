"""Tests for vision_workflow_builder.activities.kinds."""

import pytest

from vision_workflow_builder.activities.errors import ActivityError, ActivityErrorCode
from vision_workflow_builder.activities.kinds import DEBUG_SLEEP, DEBUG_SLEEP_KIND, KindRegistry, WorkerKind
from vision_workflow_builder.activities.queues import ActivityNeeds


def test_builtin_kinds_are_registered() -> None:
    """The debug worker is available by default and runs as a module."""
    registry = KindRegistry()
    assert registry.names() == [DEBUG_SLEEP_KIND]
    assert registry.get(DEBUG_SLEEP_KIND) is DEBUG_SLEEP
    assert DEBUG_SLEEP.entry == ("-m", "vision_workflow_builder.workers.debug_sleep")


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
