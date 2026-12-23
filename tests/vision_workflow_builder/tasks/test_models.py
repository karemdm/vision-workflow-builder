"""Tests for vision_workflow_builder.tasks.models."""

from vision_workflow_builder.tasks.models import JOB_SIZE, ItemKind, ItemSpec, JobAction, JobStage, JobState


def test_default_job_size_is_fifty() -> None:
    """The design fixes 50 items per job."""
    assert JOB_SIZE == 50


def test_enum_values_are_the_stored_strings() -> None:
    """Enums serialise to the text stored in the database."""
    assert [stage.value for stage in JobStage] == ["annotation", "validation", "accepted"]
    assert [state.value for state in JobState] == ["new", "in_progress", "completed", "rejected"]
    assert [action.value for action in JobAction] == ["start", "finish", "accept", "reject"]


def test_item_spec_defaults() -> None:
    """Optional fields default to None."""
    spec = ItemSpec(ItemKind.IMAGE, "0" * 64, 1, "a.png")
    assert (spec.source_path, spec.video_key, spec.frame_index, spec.timestamp_seconds) == (None,) * 4
