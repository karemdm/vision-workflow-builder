"""Tests for vision_workflow_builder.orchestration.run_files."""

import os
import re
from pathlib import Path

import pytest
from sqlalchemy.orm import Session
from tests.vision_workflow_builder.conftest import FakeClock
from tests.vision_workflow_builder.storage.test_project_tables import add_project
from tests.vision_workflow_builder.storage.test_run_tables import block_run, insert

from vision_workflow_builder.core.errors import AppError
from vision_workflow_builder.orchestration import run_files
from vision_workflow_builder.orchestration.run_files import (
    ArtifactLocation,
    ArtifactRole,
    finish_purge,
    folder_bytes,
    folder_name,
    mark_purge,
    marked_purges,
    read_run_input,
    record_artifact,
    refresh_sizes,
    relative_path,
    remove_for_good,
    remove_project_files,
    remove_role_files,
    run_folder,
    short_id,
    unused_short_id,
    write_run_input,
)
from vision_workflow_builder.storage import run_tables
from vision_workflow_builder.storage.run_tables import Artifact, BlockRun

DOCUMENT = {"params": {"folder": "C:/data"}, "upstream": [], "name": "Rua"}


def make_link(target: Path, link: Path) -> None:
    """Create a link to a folder: a symbolic link, or a junction on Windows without that right.

    Args:
        target: Existing folder.
        link: Path of the new link.
    """
    try:
        os.symlink(target, link, target_is_directory=True)
    except OSError:
        if os.name != "nt":
            pytest.skip("links cannot be created here")
        import _winapi  # noqa: PLC0415 - Windows only

        _winapi.CreateJunction(str(target), str(link))


@pytest.fixture
def workspace(tmp_path: Path) -> Path:
    """Provide an empty workspace folder.

    Args:
        tmp_path: Temporary folder.

    Returns:
        ``<tmp>/ws``.
    """
    folder = tmp_path / "ws"
    folder.mkdir()
    return folder


@pytest.fixture
def run(session: Session, clock: FakeClock) -> BlockRun:
    """Insert a queued Import block run ``b1`` of node ``n1`` in project ``p-P``.

    Args:
        session: Session on a migrated database.
        clock: Fake clock.

    Returns:
        The block run row.
    """
    row = block_run(add_project(session, clock).id, clock)
    insert(session, row)
    return row


def write(path: Path, size: int) -> Path:
    """Write a file of a given size, creating its folders.

    Args:
        path: File to write.
        size: Number of bytes.

    Returns:
        The path.
    """
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(b"x" * size)
    return path


def test_value_lists_mirror_the_storage_checks() -> None:
    """Artifact roles and locations equal the CHECK value lists of the table."""
    assert {role.value for role in ArtifactRole} == set(run_tables.ARTIFACT_ROLES)
    assert {location.value for location in ArtifactLocation} == set(run_tables.ARTIFACT_LOCATIONS)


def test_short_ids_are_eight_lowercase_base32_characters() -> None:
    """A short id is a safe folder name of eight base32 characters."""
    ids = {short_id() for _ in range(50)}
    assert len(ids) == 50 and all(re.fullmatch(r"[a-z2-7]{8}", value) for value in ids)


def test_unused_short_id_skips_taken_ids(
    session: Session, run: BlockRun, monkeypatch: pytest.MonkeyPatch
) -> None:
    """An id already held by a row is drawn again; endless collisions stop with an error."""
    drawn = iter(["b1", "b1", "free0000"])
    monkeypatch.setattr(run_files, "short_id", lambda: next(drawn))
    assert unused_short_id(session, BlockRun) == "free0000"
    monkeypatch.setattr(run_files, "short_id", lambda: "b1")
    with pytest.raises(RuntimeError):
        unused_short_id(session, BlockRun)


@pytest.mark.parametrize("value", ["", ".", "..", "a/b", "a\\b", "C:x", "/abs"])
def test_folder_names_must_be_one_plain_segment(value: str) -> None:
    """Ids that would leave or nest the run folder are refused."""
    with pytest.raises(AppError) as caught:
        folder_name(value)
    assert caught.value.code == "path_unsafe"


def test_run_folder_layout(workspace: Path) -> None:
    """A run lives at projects/<pid>/runs/<block_id>/<run_id> with input, output and tmp."""
    folder = run_folder(workspace, "p", "n1", "abcd2345")
    assert folder.root == workspace / "projects" / "p" / "runs" / "n1" / "abcd2345"
    assert folder.input_file == folder.root / "input" / "input.json"
    assert folder.role_dir(ArtifactRole.TMP) == folder.root / "tmp"


def test_write_run_input_creates_the_folder_and_records_the_snapshot(
    session: Session, workspace: Path, run: BlockRun
) -> None:
    """Queue time writes input.json, one input artifact row and the input size; writing again updates."""
    path = write_run_input(session, workspace, run, DOCUMENT)
    folder = run_folder(workspace, "p-P", "n1", "b1")
    assert all(folder.role_dir(role).is_dir() for role in ArtifactRole)
    assert read_run_input(workspace, run) == DOCUMENT
    row = session.query(Artifact).one()
    assert (row.role, row.location, row.path) == ("input", "run", "projects/p-P/runs/n1/b1/input/input.json")
    assert run.bytes_input == row.bytes == path.stat().st_size
    write_run_input(session, workspace, run, DOCUMENT | {"name": "Rua das Flores"})
    assert session.query(Artifact).count() == 1
    assert run.bytes_input == session.query(Artifact).one().bytes == path.stat().st_size


@pytest.mark.parametrize("block_id", [None, "n1"])
def test_actions_have_no_run_folder(
    session: Session, workspace: Path, clock: FakeClock, block_id: str | None
) -> None:
    """An action row, with a block or without, cannot write an input snapshot nor read one."""
    action = block_run(
        add_project(session, clock).id, clock, kind="action", block_id=block_id, action="export"
    )
    insert(session, action)
    with pytest.raises(ValueError, match="no run folder"):
        write_run_input(session, workspace, action, DOCUMENT)
    with pytest.raises(FileNotFoundError):
        read_run_input(workspace, action)
    assert not (workspace / "projects").exists()


def test_sizes_count_the_run_folder_and_activity_artifacts(
    session: Session, workspace: Path, run: BlockRun
) -> None:
    """Outputs in an activity folder and tmp files under the run folder add to the cached sizes."""
    write_run_input(session, workspace, run, DOCUMENT)
    results = workspace / "activities" / "a1" / "results"
    write(results / "i1.json", 10)
    write(results / "sub" / "i2.json", 5)
    row = record_artifact(session, workspace, run.id, ArtifactRole.OUTPUT, ArtifactLocation.ACTIVITY, results)
    assert (row.path, row.bytes) == ("activities/a1/results", 15)
    write(run_folder(workspace, "p-P", "n1", "b1").role_dir(ArtifactRole.TMP) / "scratch", 7)
    write(results / "i3.json", 1)
    refresh_sizes(session, workspace, run)
    assert (run.bytes_output, run.bytes_tmp, row.bytes) == (16, 7, 16)


def test_relative_paths_stay_inside_the_workspace(workspace: Path, tmp_path: Path) -> None:
    """The workspace itself and anything outside it cannot be recorded."""
    assert relative_path(workspace, workspace / "a" / "b") == "a/b"
    for path in (workspace, tmp_path / "elsewhere"):
        with pytest.raises(AppError):
            relative_path(workspace, path)


def test_folder_bytes_skips_links_and_missing_paths(workspace: Path, tmp_path: Path) -> None:
    """A missing path weighs nothing and a linked folder is not followed."""
    assert folder_bytes(workspace / "missing") == 0
    outside = tmp_path / "outside"
    write(outside / "big", 100)
    write(workspace / "own", 3)
    make_link(outside, workspace / "link")
    assert folder_bytes(workspace) == 3
    assert folder_bytes(workspace / "link") == 0


def test_remove_for_good_removes_links_not_targets(workspace: Path, tmp_path: Path) -> None:
    """A link is removed as a link; its target stays."""
    target = tmp_path / "target"
    write(target / "kept", 1)
    make_link(target, workspace / "link")
    remove_for_good(workspace / "link")
    assert not os.path.lexists(workspace / "link") and (target / "kept").is_file()


def test_remove_for_good_reports_files_still_there(workspace: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """A folder another program keeps open is reported, not silently left."""
    write(workspace / "held" / "file", 1)
    monkeypatch.setattr(run_files.shutil, "rmtree", lambda *_args, **_kwargs: None)
    with pytest.raises(OSError, match="could not be removed"):
        remove_for_good(workspace / "held")


def test_remove_role_files_deletes_files_and_rows(session: Session, workspace: Path, run: BlockRun) -> None:
    """Outputs go with their activity results and row; inputs and tmp files go, their folders stay."""
    write_run_input(session, workspace, run, DOCUMENT)
    results = write(workspace / "activities" / "a1" / "results" / "i1.json", 12).parent
    record_artifact(session, workspace, run.id, ArtifactRole.OUTPUT, ArtifactLocation.ACTIVITY, results)
    assert remove_role_files(session, workspace, run, ArtifactRole.OUTPUT) == 12
    assert not results.exists() and (workspace / "activities" / "a1").is_dir()
    assert [row.role for row in session.query(Artifact)] == ["input"]
    size = run.bytes_input
    assert remove_role_files(session, workspace, run, ArtifactRole.INPUT) == size
    folder = run_folder(workspace, "p-P", "n1", "b1")
    assert folder.role_dir(ArtifactRole.INPUT).is_dir() and not folder.input_file.exists()
    assert (session.query(Artifact).count(), run.bytes_input, run.bytes_output) == (0, 0, 0)
    write(folder.role_dir(ArtifactRole.TMP) / "nested" / "scratch", 9)
    assert remove_role_files(session, workspace, run, ArtifactRole.TMP) == 9
    assert folder.role_dir(ArtifactRole.TMP).is_dir() and run.bytes_tmp == 0


def test_purge_marks_removes_folders_and_finishes(workspace: Path) -> None:
    """The marker comes first and survives the folder removal, which can run again; finish removes it."""
    with pytest.raises(ValueError, match="marked first"):
        remove_project_files(workspace, "p", [])
    write(run_folder(workspace, "p", "n1", "r1").input_file, 4)
    activity = write(workspace / "activities" / "a1" / "log.txt", 2).parent
    other = write(workspace / "activities" / "a2" / "log.txt", 2).parent
    marker = mark_purge(workspace, "p")
    assert marked_purges(workspace) == ["p"]
    for _ in range(2):
        remove_project_files(workspace, "p", [activity])
    assert [child.name for child in marker.parent.iterdir()] == [".purging"]
    assert not activity.exists() and other.is_dir()
    finish_purge(workspace, "p")
    assert not marker.parent.exists() and marked_purges(workspace) == []


def test_purge_refuses_activity_folders_outside_the_workspace(workspace: Path, tmp_path: Path) -> None:
    """A folder outside the workspace is never deleted by a purge."""
    outside = write(tmp_path / "outside" / "file", 1).parent
    mark_purge(workspace, "p")
    with pytest.raises(AppError):
        remove_project_files(workspace, "p", [outside])
    assert outside.is_dir()
