"""Tests for vision_workflow_builder.activities.queues."""

import pytest

from vision_workflow_builder.activities.errors import ActivityError, ActivityErrorCode
from vision_workflow_builder.activities.queues import (
    ActivityNeeds,
    QueueSpec,
    gpu_queue_name,
    parse_gpu_index,
    queue_spec,
    queue_specs,
    select_queue,
)


def test_fixed_queue_concurrency() -> None:
    """Light runs two at a time; io, net and cpu one at a time."""
    assert queue_spec("light") == QueueSpec("light", 2)
    assert [queue_spec(name).concurrency for name in ("io", "net", "cpu")] == [1, 1, 1]


def test_gpu_queues() -> None:
    """Each GPU has its own queue with one slot."""
    assert gpu_queue_name(1) == "gpu:1"
    assert queue_spec("gpu:3") == QueueSpec("gpu:3", 1)
    assert [spec.name for spec in queue_specs([1, 0, 1])] == ["light", "io", "net", "cpu", "gpu:0", "gpu:1"]


def test_negative_gpu_index_is_refused() -> None:
    """GPU indices start at zero."""
    with pytest.raises(ActivityError) as raised:
        gpu_queue_name(-1)
    assert raised.value.code is ActivityErrorCode.INVALID_VALUE


@pytest.mark.parametrize(("queue", "index"), [("gpu:2", 2), ("cpu", None), ("gpu:", None), ("gpu:x", None)])
def test_parse_gpu_index(queue: str, index: int | None) -> None:
    """Only well-formed GPU queue names have an index."""
    assert parse_gpu_index(queue) == index


def test_unknown_queue_is_refused() -> None:
    """A name that is not a queue raises a coded error."""
    with pytest.raises(ActivityError) as raised:
        queue_spec("disk")
    assert raised.value.code is ActivityErrorCode.UNKNOWN_QUEUE


@pytest.mark.parametrize(
    ("needs", "queue"),
    [
        (ActivityNeeds.LIGHT, "light"),
        (ActivityNeeds.IO, "io"),
        (ActivityNeeds.NET, "net"),
        (ActivityNeeds.COMPUTE, "cpu"),
    ],
)
def test_needs_map_to_queues_without_gpu(needs: ActivityNeeds, queue: str) -> None:
    """Without GPU support each need has its own queue."""
    assert select_queue(needs, supports_gpu=True) == queue


def test_compute_goes_to_least_loaded_gpu() -> None:
    """GPU-capable compute work goes to the least loaded GPU, lowest index on ties."""
    assert select_queue(ActivityNeeds.COMPUTE, supports_gpu=True, gpu_indices=[1, 0]) == "gpu:0"
    loaded = select_queue(ActivityNeeds.COMPUTE, supports_gpu=True, gpu_indices=[0, 1], gpu_load={0: 2, 1: 1})
    assert loaded == "gpu:1"


def test_compute_without_gpu_support_uses_cpu() -> None:
    """Work that cannot use a GPU stays on the CPU queue even when GPUs exist."""
    assert select_queue(ActivityNeeds.COMPUTE, gpu_indices=[0]) == "cpu"


def test_io_never_goes_to_gpu() -> None:
    """Only compute work can use a GPU queue."""
    assert select_queue(ActivityNeeds.IO, supports_gpu=True, gpu_indices=[0]) == "io"
