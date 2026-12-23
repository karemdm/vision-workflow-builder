"""Queue definitions and the choice of a queue when an activity is submitted.

Device detection is not done here: the caller passes the indices of the available GPUs.
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from enum import StrEnum

from vision_workflow_builder.activities.errors import ActivityError, ActivityErrorCode

LIGHT_QUEUE = "light"
IO_QUEUE = "io"
NET_QUEUE = "net"
CPU_QUEUE = "cpu"
GPU_QUEUE_PREFIX = "gpu:"
GPU_CONCURRENCY = 1


class ActivityNeeds(StrEnum):
    """Main resource an activity needs, used to choose its queue."""

    LIGHT = "light"
    IO = "io"
    NET = "net"
    COMPUTE = "compute"


@dataclass(frozen=True)
class QueueSpec:
    """A named queue and how many of its activities may run at the same time.

    Attributes:
        name: Queue name, e.g. ``"cpu"`` or ``"gpu:0"``.
        concurrency: Maximum number of running activities.
    """

    name: str
    concurrency: int


FIXED_QUEUES: dict[str, QueueSpec] = {
    LIGHT_QUEUE: QueueSpec(LIGHT_QUEUE, 2),
    IO_QUEUE: QueueSpec(IO_QUEUE, 1),
    NET_QUEUE: QueueSpec(NET_QUEUE, 1),
    CPU_QUEUE: QueueSpec(CPU_QUEUE, 1),
}

NEEDS_QUEUES: dict[ActivityNeeds, str] = {
    ActivityNeeds.LIGHT: LIGHT_QUEUE,
    ActivityNeeds.IO: IO_QUEUE,
    ActivityNeeds.NET: NET_QUEUE,
    ActivityNeeds.COMPUTE: CPU_QUEUE,
}


def gpu_queue_name(index: int) -> str:
    """Return the name of the queue of one GPU.

    Args:
        index: GPU index (zero or more).

    Returns:
        ``"gpu:<index>"``.

    Raises:
        ActivityError: With ``INVALID_VALUE`` for a negative index.
    """
    if index < 0:
        raise ActivityError(ActivityErrorCode.INVALID_VALUE, f"GPU index {index} is negative")
    return f"{GPU_QUEUE_PREFIX}{index}"


def parse_gpu_index(queue: str) -> int | None:
    """Extract the GPU index from a queue name.

    Args:
        queue: Queue name.

    Returns:
        The GPU index, or ``None`` when the queue is not a GPU queue.
    """
    suffix = queue.removeprefix(GPU_QUEUE_PREFIX)
    if suffix == queue or not suffix.isdigit():
        return None
    return int(suffix)


def queue_spec(queue: str) -> QueueSpec:
    """Return the definition of a queue.

    Args:
        queue: Queue name.

    Returns:
        Its specification.

    Raises:
        ActivityError: With ``UNKNOWN_QUEUE`` when the name is not a known queue.
    """
    if queue in FIXED_QUEUES:
        return FIXED_QUEUES[queue]
    if parse_gpu_index(queue) is not None:
        return QueueSpec(queue, GPU_CONCURRENCY)
    raise ActivityError(ActivityErrorCode.UNKNOWN_QUEUE, f"queue {queue!r} does not exist")


def queue_specs(gpu_indices: Sequence[int]) -> list[QueueSpec]:
    """List every queue available with the given GPUs.

    Args:
        gpu_indices: Indices of the available GPUs.

    Returns:
        Fixed queues first, then one queue per GPU in index order.
    """
    gpu_queues = [QueueSpec(gpu_queue_name(index), GPU_CONCURRENCY) for index in sorted(set(gpu_indices))]
    return [*FIXED_QUEUES.values(), *gpu_queues]


def select_queue(
    needs: ActivityNeeds,
    *,
    supports_gpu: bool = False,
    gpu_indices: Sequence[int] = (),
    gpu_load: Mapping[int, int] | None = None,
) -> str:
    """Choose the queue of an activity at submit time.

    A compute activity that supports a GPU goes to the least loaded available GPU (lowest index on
    ties); otherwise it goes to the CPU queue. Other needs map to their own queue.

    Args:
        needs: Main resource the activity needs.
        supports_gpu: Whether the activity can run on a GPU.
        gpu_indices: Indices of the available GPUs.
        gpu_load: Number of unfinished activities per GPU index; missing entries count as zero.

    Returns:
        The queue name.
    """
    if needs is not ActivityNeeds.COMPUTE or not supports_gpu or not gpu_indices:
        return NEEDS_QUEUES[needs]
    load = gpu_load or {}
    _, best = min((load.get(index, 0), index) for index in set(gpu_indices))
    return gpu_queue_name(best)
