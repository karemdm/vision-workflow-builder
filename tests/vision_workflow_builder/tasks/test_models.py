"""Tests for vision_workflow_builder.tasks.models."""

from vision_workflow_builder.storage import project_tables
from vision_workflow_builder.tasks.models import (
    JOB_SIZE,
    ItemKind,
    ItemSpec,
    JobAction,
    JobStage,
    JobState,
    SourceKind,
)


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


def test_database_checks_match_the_enums() -> None:
    """The CHECK constraints of the tables list exactly the enum values."""
    assert tuple(SourceKind) == project_tables.SOURCE_KINDS
    assert tuple(ItemKind) == project_tables.ITEM_KINDS
    assert tuple(JobStage) == project_tables.JOB_STAGES
    assert tuple(JobState) == project_tables.JOB_STATES
