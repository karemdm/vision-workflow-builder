"""Tests for vision_workflow_builder.tasks.views."""

from datetime import UTC, datetime

from vision_workflow_builder.storage.project_tables import Item, Job, Task
from vision_workflow_builder.tasks.models import ItemKind, JobStage, JobState, SourceKind
from vision_workflow_builder.tasks.views import item_view, job_view, task_view

NOW = datetime(2030, 1, 1, tzinfo=UTC)


def test_task_view_converts_enums() -> None:
    """The source kind becomes an enum."""
    row = Task(
        id="t", project_id="p", name="T", source_kind="video", job_size=50, item_count=3,
        created_at=NOW, updated_at=NOW,
    )  # fmt: skip
    view = task_view(row)
    assert (view.source_kind, view.item_count) == (SourceKind.VIDEO, 3)


def test_job_view_converts_stage_state_and_comments() -> None:
    """Stage and state become enums and stored comments become objects."""
    row = Job(
        id="j", task_id="t", sequence=1, start_position=50, item_count=20, stage="validation", state="new",
        assignee="Ana", comments=[{"at": "x", "action": "reject", "text": "no"}],
        created_at=NOW, updated_at=NOW,
    )  # fmt: skip
    view = job_view(row)
    assert (view.stage, view.state, view.assignee) == (JobStage.VALIDATION, JobState.NEW, "Ana")
    assert view.comments[0].text == "no"


def test_item_view_converts_kind() -> None:
    """The item kind becomes an enum."""
    row = Item(
        id="i", task_id="t", kind="frame", position=0, blob_hash="0" * 64, size_bytes=1, source_name="f",
        source_path=None, video_id="v", frame_index=4, timestamp_seconds=4.0,
    )  # fmt: skip
    view = item_view(row)
    assert (view.kind, view.frame_index, view.video_id) == (ItemKind.FRAME, 4, "v")
