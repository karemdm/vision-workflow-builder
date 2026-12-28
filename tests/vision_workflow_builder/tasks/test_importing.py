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
from vision_workflow_builder.tasks.importing import (
    PREDICT_ONLY_PARAM,
    ImportSpec,
    import_params,
    is_reserved_name,
    resolve_source,
    submit_import,
)


class RecordingRunner:
    """Records what is submitted."""

    def __init__(self) -> None:
        """Start with no submissions."""
        self.calls: list[tuple[str, dict[str, Any], str | None]] = []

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
        self.calls.append((kind, params, project_id))
        return "queued"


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
    assert params[PREDICT_ONLY_PARAM] is False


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


@pytest.mark.parametrize(
    "raw",
    [
        "",
        "  ",
        "C:/data/../secret",
        "../up",
        "/data/a\x00b",
        "\\\\server\\share\\folder",
        "//server/share/folder",
        "\\\\?\\C:\\data",
        "//?/C:/data",
        "\\\\.\\PhysicalDrive0",
        "//./pipe/name",
        "C:data",
        "c:",
        "C:\\data\\CON",
        "C:/data/nul.txt",
        "/data/COM1",
        "D:/x/lpt9.log/y",
        "C:/data/aux ",
    ],
    ids=lambda raw: repr(raw),
)
def test_unsafe_paths_are_refused(raw: str) -> None:
    """Empty, traversing, UNC, device, drive-relative and reserved-name paths are refused.

    The check is on the text, so it gives the same answer on every operating system.
    """
    with pytest.raises(AppError) as raised:
        resolve_source(raw, ())
    assert raised.value.code == "path_unsafe"


@pytest.mark.parametrize(
    ("component", "reserved"),
    [
        ("CON", True),
        ("nul.txt", True),
        ("Com1 .log", True),
        ("lpt9", True),
        ("COM0", False),
        ("COM10", False),
        ("console", False),
        ("a.nul", False),
    ],
)
def test_reserved_device_names(component: str, reserved: bool) -> None:
    """Only the device name (before the first dot) counts, whatever its case or extension."""
    assert is_reserved_name(component) is reserved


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


def test_roots_are_checked_before_the_file_system_is_touched(tmp_path: Path) -> None:
    """A missing path outside the roots is unsafe, not merely missing."""
    allowed = tmp_path / "allowed"
    allowed.mkdir()
    with pytest.raises(AppError) as raised:
        resolve_source(str(tmp_path / "elsewhere" / "missing"), [allowed])
    assert raised.value.code == "path_unsafe"


def test_a_symlink_that_leaves_the_roots_is_refused(tmp_path: Path) -> None:
    """A path inside a root that resolves outside it is refused after resolving."""
    allowed, outside = tmp_path / "allowed", tmp_path / "outside"
    allowed.mkdir()
    outside.mkdir()
    try:
        (allowed / "link").symlink_to(outside, target_is_directory=True)
    except OSError:
        pytest.skip("symlinks are not available")
    with pytest.raises(AppError) as raised:
        resolve_source(str(allowed / "link"), [allowed])
    assert raised.value.code == "path_unsafe"


def test_submit_queues_the_import_activity(folder: Path) -> None:
    """The activity gets the import kind, the project and the checked parameters."""
    runner = RecordingRunner()
    activity: Activity | str = submit_import(runner, "p1", ImportSpec(str(folder), job_size=10))  # type: ignore[arg-type]
    assert activity == "queued"
    kind, params, project = runner.calls[0]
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
