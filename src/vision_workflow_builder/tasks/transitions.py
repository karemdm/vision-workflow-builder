"""The validated table of job stage and state transitions."""

from types import MappingProxyType

from vision_workflow_builder.tasks.errors import TaskError, TaskErrorCode
from vision_workflow_builder.tasks.models import JobAction, JobStage, JobState

Status = tuple[JobStage, JobState]

INITIAL_STATUS: Status = (JobStage.ANNOTATION, JobState.NEW)

VALID_STATUSES: frozenset[Status] = frozenset(
    {
        (JobStage.ANNOTATION, JobState.NEW),
        (JobStage.ANNOTATION, JobState.IN_PROGRESS),
        (JobStage.ANNOTATION, JobState.REJECTED),
        (JobStage.VALIDATION, JobState.NEW),
        (JobStage.VALIDATION, JobState.IN_PROGRESS),
        (JobStage.ACCEPTED, JobState.COMPLETED),
    }
)

TRANSITIONS: MappingProxyType[tuple[JobStage, JobState, JobAction], Status] = MappingProxyType(
    {
        (JobStage.ANNOTATION, JobState.NEW, JobAction.START): (JobStage.ANNOTATION, JobState.IN_PROGRESS),
        (JobStage.ANNOTATION, JobState.REJECTED, JobAction.START): (
            JobStage.ANNOTATION,
            JobState.IN_PROGRESS,
        ),
        (JobStage.ANNOTATION, JobState.IN_PROGRESS, JobAction.FINISH): (JobStage.VALIDATION, JobState.NEW),
        (JobStage.VALIDATION, JobState.NEW, JobAction.START): (JobStage.VALIDATION, JobState.IN_PROGRESS),
        (JobStage.VALIDATION, JobState.IN_PROGRESS, JobAction.ACCEPT): (
            JobStage.ACCEPTED,
            JobState.COMPLETED,
        ),
        (JobStage.VALIDATION, JobState.IN_PROGRESS, JobAction.REJECT): (
            JobStage.ANNOTATION,
            JobState.REJECTED,
        ),
    }
)


def next_status(stage: JobStage, state: JobState, action: JobAction) -> Status:
    """Look up where an action takes a job.

    Args:
        stage: Current stage.
        state: Current state.
        action: Action requested.

    Returns:
        The new stage and state.

    Raises:
        TaskError: With ``INVALID_TRANSITION`` when the action is not allowed from this status.
    """
    target = TRANSITIONS.get((stage, state, action))
    if target is None:
        raise TaskError(
            TaskErrorCode.INVALID_TRANSITION,
            f"cannot {action.value} a job that is {state.value} in {stage.value}",
            {"stage": stage.value, "state": state.value, "action": action.value},
        )
    return target
