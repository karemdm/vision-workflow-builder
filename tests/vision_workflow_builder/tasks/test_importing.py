"""Tests for vision_workflow_builder.tasks.importing."""

from pathlib import Path
from typing import Any

import pytest
from tests.vision_workflow_builder.media.conftest import write_image

from vision_workflow_builder.activities.kinds import DATA_IMPORT_KIND
from vision_workflow_builder.activities.models import Activity
from vision_workflow_builder.core.errors import AppError
from vision_workflow_builder.projects.errors import ProjectError
from vision_workflow_builder.tasks.errors import TaskError
from vision_workflow_builder.tasks.importing import ImportSpec, import_params, resolve_source, submit_import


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


def test_params_for_a_folder_use_defaults_and_the_folder_name(folder: Path) -> None:
    """The name defaults to the folder name and the resolved path is passed on."""
    params = import_params(ImportSpec(str(folder)))
    assert params["name"] == "Holiday Photos" and params["path"] == str(folder.resolve())
    assert (params["job_size"], params["target_fps"], params["every_nth"]) == (50, 1.0, None)
    assert params["recursive"] is True and params["near_duplicate_distance"] == 4


def test_params_for_a_video_use_the_file_stem(tmp_path: Path) -> None:
    """A video path is accepted and named after the file without its extension."""
    video = tmp_path / "Clip One.MP4"
    video.write_bytes(b"")
    assert import_params(ImportSpec(str(video), name="  Mine "))["name"] == "Mine"
    assert import_params(ImportSpec(str(video)))["name"] == "Clip One"


@pytest.mark.parametrize(
    ("changes", "field"),
    [
        ({"job_size": 0}, "job_size"),
        ({"job_size": 5000}, "job_size"),
        ({"target_fps": 0.0}, "target_fps"),
        ({"target_fps": float("nan")}, "target_fps"),
        ({"every_nth": 0}, "every_nth"),
        ({"max_frames": 0}, "max_frames"),
        ({"frame_format": "gif"}, "frame_format"),
        ({"near_duplicate_distance": 65}, "near_duplicate_distance"),
        ({"near_duplicate_distance": -1}, "near_duplicate_distance"),
    ],
)
def test_invalid_numbers_and_choices_are_refused(folder: Path, changes: dict[str, Any], field: str) -> None:
    """Out-of-range values raise a validation error that names the field."""
    with pytest.raises(TaskError) as raised:
        import_params(ImportSpec(str(folder), **changes))
    assert raised.value.params["field"] == field


def test_blank_task_name_is_refused(folder: Path) -> None:
    """The shared name rule applies."""
    with pytest.raises(ProjectError):
        import_params(ImportSpec(str(folder), name="   "))


@pytest.mark.parametrize("raw", ["", "  ", "C:/data/../secret", "../up", "/data/a\x00b"])
def test_unsafe_paths_are_refused(raw: str) -> None:
    """Empty paths, traversal segments and null bytes raise ``path_unsafe``."""
    with pytest.raises(AppError) as raised:
        resolve_source(raw, ())
    assert raised.value.code == "path_unsafe"


def test_relative_missing_and_wrong_type_paths_are_refused(tmp_path: Path) -> None:
    """The path must be absolute, exist, and be a folder or a video."""
    text = tmp_path / "notes.txt"
    text.write_text("x")
    for raw in ("relative/dir", str(tmp_path / "missing"), str(text)):
        with pytest.raises(TaskError) as raised:
            resolve_source(raw, ())
        assert raised.value.params["field"] == "path"


def test_allowed_roots_limit_the_source(tmp_path: Path, folder: Path) -> None:
    """A folder outside every allowed root is refused, one inside is accepted."""
    other = tmp_path / "other"
    other.mkdir()
    assert resolve_source(str(folder), [tmp_path]) == folder.resolve()
    with pytest.raises(AppError) as raised:
        resolve_source(str(folder), [other])
    assert raised.value.code == "path_unsafe"


def test_submit_queues_the_import_activity(folder: Path) -> None:
    """The activity gets the import kind, the project and the checked parameters."""
    calls: list[tuple[str, dict[str, Any], str | None]] = []

    class Runner:
        """Records what is submitted."""

        def submit(self, kind: str, params: dict[str, Any], *, project_id: str, priority: object) -> str:
            """Record a submission.

            Args:
                kind: Activity kind.
                params: Worker parameters.
                project_id: Project.
                priority: Priority (ignored).

            Returns:
                A stand-in for the activity.
            """
            calls.append((kind, params, project_id))
            return "queued"

    activity: Activity | str = submit_import(Runner(), "p1", ImportSpec(str(folder), job_size=10))  # type: ignore[arg-type]
    assert activity == "queued"
    kind, params, project = calls[0]
    assert (kind, project, params["job_size"], params["name"]) == (
        DATA_IMPORT_KIND,
        "p1",
        10,
        "Holiday Photos",
    )


def test_invalid_request_queues_nothing(tmp_path: Path) -> None:
    """Validation happens before the runner is touched."""
    with pytest.raises(TaskError):
        submit_import(None, "p1", ImportSpec(str(tmp_path / "missing")))  # type: ignore[arg-type]
