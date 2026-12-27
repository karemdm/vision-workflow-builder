"""Run folders of block runs: short ids, the input snapshot, artifact rows, sizes, removal and purge.

Layout (docs/design/13-slice1-contracts.md §3)::

    <workspace>/projects/<pid>/runs/<block_id>/<run_id>/
      input/input.json   resolved inputs, written at queue time
      output/            empty in slice 1
      tmp/               empty in slice 1

Slice 1 moves no files: activity folders stay where the runner puts them and an ``artifacts`` row
with ``location = activity`` points at them. Paths in rows are relative to the workspace, with
forward slashes. A purge writes ``projects/<pid>/.purging`` first, deletes folders, lets the caller
delete rows, and removes the marker last, so a restart can finish a marked purge.

``folder_bytes`` and ``remove_for_good`` are adapted from karemdm/continuous-learning (Apache-2.0),
``ml/core/cleanup.py`` and ``ml/core/purge.py``.
"""

import base64
import json
import os
import secrets
import shutil
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from enum import StrEnum
from pathlib import Path
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from vision_workflow_builder.core.atomic import atomic_write_bytes, atomic_write_text
from vision_workflow_builder.core.errors import AppError
from vision_workflow_builder.core.paths import SEPARATORS, check_relative_part, safe_join
from vision_workflow_builder.pipeline.run_states import BlockRunKind
from vision_workflow_builder.storage.ids import new_id
from vision_workflow_builder.storage.run_tables import Artifact, BlockRun, PipelineRun
from vision_workflow_builder.workers.file_retry import read_text_with_retry
from vision_workflow_builder.workflow.hashing import canonical_json_bytes

PROJECTS_DIR = "projects"
RUNS_DIR = "runs"
INPUT_DIR = "input"
OUTPUT_DIR = "output"
TMP_DIR = "tmp"
INPUT_FILE = "input.json"
PURGE_MARKER = ".purging"
SHORT_ID_BYTES = 5
"""Five random bytes are exactly eight base32 characters."""
SHORT_ID_ATTEMPTS = 20
PATH_UNSAFE = "path_unsafe"


class ArtifactRole(StrEnum):
    """What a run file is for: its resolved inputs, its kept outputs or removable scratch."""

    INPUT = "input"
    OUTPUT = "output"
    TMP = "tmp"


class ArtifactLocation(StrEnum):
    """Where a run file lives: under the run folder or inside an activity folder."""

    RUN = "run"
    ACTIVITY = "activity"


ROLE_DIRS: Mapping[ArtifactRole, str] = {
    ArtifactRole.INPUT: INPUT_DIR,
    ArtifactRole.OUTPUT: OUTPUT_DIR,
    ArtifactRole.TMP: TMP_DIR,
}
ROLE_SIZE_COLUMNS: Mapping[ArtifactRole, str] = {
    ArtifactRole.INPUT: "bytes_input",
    ArtifactRole.OUTPUT: "bytes_output",
    ArtifactRole.TMP: "bytes_tmp",
}


@dataclass(frozen=True)
class RunFolder:
    """The folder of one block run.

    Attributes:
        root: ``<workspace>/projects/<pid>/runs/<block_id>/<run_id>``.
    """

    root: Path

    def role_dir(self, role: ArtifactRole) -> Path:
        """Give the subfolder that holds the files of a role.

        Args:
            role: Artifact role.

        Returns:
            ``input``, ``output`` or ``tmp`` under the run folder.
        """
        return self.root / ROLE_DIRS[role]

    @property
    def input_file(self) -> Path:
        """Give the resolved-input snapshot of the run.

        Returns:
            ``input/input.json`` under the run folder.
        """
        return self.role_dir(ArtifactRole.INPUT) / INPUT_FILE


def short_id() -> str:
    """Draw a short random run id.

    Returns:
        Eight lowercase base32 characters (40 random bits), safe as a folder name.
    """
    return base64.b32encode(secrets.token_bytes(SHORT_ID_BYTES)).decode("ascii").lower()


def unused_short_id(session: Session, model: type[PipelineRun] | type[BlockRun]) -> str:
    """Draw a short id that no row of a run table holds yet.

    Args:
        session: Open session.
        model: ``PipelineRun`` or ``BlockRun``.

    Returns:
        A short id free in that table (so free in every project).

    Raises:
        RuntimeError: If every attempt collided, which only a broken random source can cause.
    """
    for _ in range(SHORT_ID_ATTEMPTS):
        candidate = short_id()
        if session.get(model, candidate) is None:
            return candidate
    raise RuntimeError("no free short id was found")


def folder_name(value: str) -> str:
    """Check that a value can be used as one folder name.

    Args:
        value: Project id, block id or run id.

    Returns:
        The value unchanged.

    Raises:
        AppError: With code ``path_unsafe`` for an empty, absolute, nested or parent-relative value.
    """
    check_relative_part(value)
    if value == "." or SEPARATORS.search(value):
        raise AppError(PATH_UNSAFE, {"part": value}, "The path escapes the allowed folder")
    return value


def project_dir(workspace: Path, project_id: str) -> Path:
    """Give the folder of a project's run files.

    Args:
        workspace: Workspace folder.
        project_id: Project id.

    Returns:
        ``<workspace>/projects/<pid>``.
    """
    return workspace / PROJECTS_DIR / folder_name(project_id)


def run_folder(workspace: Path, project_id: str, block_id: str, run_id: str) -> RunFolder:
    """Give the folder of a block run without creating it.

    Args:
        workspace: Workspace folder.
        project_id: Project id.
        block_id: Node id of the block in the canvas document.
        run_id: Short id of the block run.

    Returns:
        The run folder.
    """
    return RunFolder(
        project_dir(workspace, project_id) / RUNS_DIR / folder_name(block_id) / folder_name(run_id)
    )


def block_run_folder(workspace: Path, block_run: BlockRun) -> RunFolder | None:
    """Give the folder of a stored block run.

    Args:
        workspace: Workspace folder.
        block_run: The block run row.

    Returns:
        Its run folder, or ``None`` for an action row (with or without a block) and a row with no block:
        actions get no run folder (13 §2.4).
    """
    if block_run.kind == BlockRunKind.ACTION or block_run.block_id is None:
        return None
    return run_folder(workspace, block_run.project_id, block_run.block_id, block_run.id)


def create_run_folder(workspace: Path, block_run: BlockRun) -> RunFolder:
    """Create the folder of a block run with its empty input, output and tmp subfolders.

    Args:
        workspace: Workspace folder.
        block_run: The block run row; it must belong to a block.

    Returns:
        The run folder.

    Raises:
        ValueError: If the row is an action row or has no block.
    """
    folder = block_run_folder(workspace, block_run)
    if folder is None:
        raise ValueError(f"block run {block_run.id} is an action or has no block, so no run folder")
    for role in ArtifactRole:
        folder.role_dir(role).mkdir(parents=True, exist_ok=True)
    return folder


def relative_path(workspace: Path, path: Path) -> str:
    """Express a path inside the workspace as the text stored in an artifact row.

    Args:
        workspace: Workspace folder.
        path: File or folder inside it.

    Returns:
        The path relative to the workspace, with forward slashes.

    Raises:
        AppError: With code ``path_unsafe`` when the path is outside the workspace.
    """
    root = workspace.resolve()
    resolved = path.resolve()
    if resolved == root or not resolved.is_relative_to(root):
        raise AppError(PATH_UNSAFE, {"part": str(path)}, "The path escapes the allowed folder")
    return resolved.relative_to(root).as_posix()


def is_link(path: Path) -> bool:
    """Tell whether a path is a symbolic link or a Windows junction.

    Args:
        path: The path.

    Returns:
        ``True`` for a link of either kind; links are never followed.
    """
    return path.is_symlink() or os.path.isjunction(path)


def folder_bytes(path: Path) -> int:
    """Add up the size of a file, or of the files under a folder.

    Links are not followed and files that vanish while counting are skipped, since a worker may be
    writing.

    Args:
        path: File or folder.

    Returns:
        The bytes on disk, 0 when the path does not exist.
    """
    if is_link(path):
        return 0
    if path.is_file():
        return path.stat().st_size
    total = 0
    for parent, folders, files in os.walk(path):
        folders[:] = [name for name in folders if not is_link(Path(parent, name))]
        for name in files:
            try:
                total += Path(parent, name).lstat().st_size
            except FileNotFoundError:
                continue
    return total


def remove_for_good(path: Path) -> None:
    """Delete a file or folder, or a link without following it.

    Args:
        path: The path; a missing path is ignored.

    Raises:
        OSError: If the path is still there (a file held open by another program).
    """
    if is_link(path) or path.is_file():
        path.unlink(missing_ok=True)
    elif path.is_dir():
        shutil.rmtree(path, ignore_errors=True)
    if path.exists() or path.is_symlink():
        raise OSError(f"{path} could not be removed; another program may hold it open")


def record_artifact(
    session: Session,
    workspace: Path,
    block_run_id: str,
    role: ArtifactRole,
    location: ArtifactLocation,
    path: Path,
) -> Artifact:
    """Write or update the artifact row of a run file and measure it.

    Args:
        session: Open write session.
        workspace: Workspace folder.
        block_run_id: Owning block run.
        role: What the file is for.
        location: ``run`` under the run folder, ``activity`` inside an activity folder.
        path: The file or folder; it is not moved.

    Returns:
        The row, added to the session; one row per path and block run.
    """
    stored = relative_path(workspace, path)
    row = session.scalars(
        select(Artifact).where(Artifact.block_run_id == block_run_id, Artifact.path == stored)
    ).one_or_none()
    if row is None:
        row = Artifact(id=new_id(), block_run_id=block_run_id, path=stored)
        session.add(row)
    row.role = role.value
    row.location = location.value
    row.bytes = folder_bytes(path)
    return row


def refresh_sizes(session: Session, workspace: Path, block_run: BlockRun) -> None:
    """Measure a block run's files again and cache the input, output and tmp totals on its row.

    A role's total is its run subfolder plus the artifacts of that role inside activity folders;
    artifacts under the run folder are already inside the subfolder, so nothing counts twice.

    Args:
        session: Open write session.
        workspace: Workspace folder.
        block_run: The block run row.
    """
    folder = block_run_folder(workspace, block_run)
    totals = {role: folder_bytes(folder.role_dir(role)) if folder else 0 for role in ArtifactRole}
    for row in session.scalars(select(Artifact).where(Artifact.block_run_id == block_run.id)):
        row.bytes = folder_bytes(safe_join(workspace, row.path))
        if row.location == ArtifactLocation.ACTIVITY or folder is None:
            totals[ArtifactRole(row.role)] += row.bytes
    for role, column in ROLE_SIZE_COLUMNS.items():
        setattr(block_run, column, totals[role])


def write_run_input(
    session: Session, workspace: Path, block_run: BlockRun, document: Mapping[str, Any]
) -> Path:
    """Create the run folder, write the resolved-input snapshot and record it (13 §3).

    Args:
        session: Open write session.
        workspace: Workspace folder.
        block_run: The queued block run; it must belong to a block.
        document: Resolved inputs: upstream run ids, fingerprints, params, resolved model and graph.

    Returns:
        The written ``input/input.json``.
    """
    folder = create_run_folder(workspace, block_run)
    atomic_write_bytes(folder.input_file, canonical_json_bytes(document))
    record_artifact(
        session, workspace, block_run.id, ArtifactRole.INPUT, ArtifactLocation.RUN, folder.input_file
    )
    refresh_sizes(session, workspace, block_run)
    return folder.input_file


def read_run_input(workspace: Path, block_run: BlockRun) -> dict[str, Any]:
    """Read the resolved-input snapshot of a block run.

    Args:
        workspace: Workspace folder.
        block_run: The block run row; it must belong to a block.

    Returns:
        The stored document.

    Raises:
        FileNotFoundError: If the run has no snapshot (never written or deleted).
    """
    folder = block_run_folder(workspace, block_run)
    if folder is None:
        raise FileNotFoundError(f"block run {block_run.id} has no run folder")
    document: dict[str, Any] = json.loads(read_text_with_retry(folder.input_file))
    return document


def remove_role_files(session: Session, workspace: Path, block_run: BlockRun, role: ArtifactRole) -> int:
    """Delete a block run's files of one role, their artifact rows, and update its sizes.

    The run subfolder of the role is emptied but kept. The caller checks that the run is not active
    and moves its state (``output_removed`` after deleting outputs).

    Args:
        session: Open write session.
        workspace: Workspace folder.
        block_run: The block run row.
        role: Which files to delete.

    Returns:
        The bytes freed.

    Raises:
        OSError: If another program keeps a file open; what could be deleted is gone.
    """
    column = ROLE_SIZE_COLUMNS[role]
    refresh_sizes(session, workspace, block_run)
    before = int(getattr(block_run, column))
    rows = session.scalars(
        select(Artifact).where(Artifact.block_run_id == block_run.id, Artifact.role == role.value)
    ).all()
    for row in rows:
        remove_for_good(safe_join(workspace, row.path))
        session.delete(row)
    folder = block_run_folder(workspace, block_run)
    if folder is not None and folder.role_dir(role).is_dir():
        for child in folder.role_dir(role).iterdir():
            remove_for_good(child)
    session.flush()
    refresh_sizes(session, workspace, block_run)
    return before - int(getattr(block_run, column))


def mark_purge(workspace: Path, project_id: str) -> Path:
    """Write the purge marker of a project, the first step of a purge.

    Args:
        workspace: Workspace folder.
        project_id: Project to purge.

    Returns:
        The marker file ``projects/<pid>/.purging``.
    """
    marker = project_dir(workspace, project_id) / PURGE_MARKER
    atomic_write_text(marker, project_id)
    return marker


def marked_purges(workspace: Path) -> list[str]:
    """List the projects whose purge was started and not finished, to finish them at start.

    Args:
        workspace: Workspace folder.

    Returns:
        Project ids, sorted.
    """
    return sorted(marker.parent.name for marker in (workspace / PROJECTS_DIR).glob(f"*/{PURGE_MARKER}"))


def remove_project_files(workspace: Path, project_id: str, activity_folders: Iterable[Path]) -> None:
    """Delete a marked project's folders: its activity folders and everything but the marker.

    Run it again after a crash: what is already gone is skipped. Rows are deleted by the caller
    afterwards, then ``finish_purge`` removes the marker.

    Args:
        workspace: Workspace folder.
        project_id: Project being purged.
        activity_folders: Folders of the project's activities (inside the workspace).

    Raises:
        ValueError: If the purge was not marked first.
        OSError: If another program keeps a file open.
    """
    root = project_dir(workspace, project_id)
    if not (root / PURGE_MARKER).is_file():
        raise ValueError(f"the purge of project {project_id} must be marked first")
    for folder in activity_folders:
        relative_path(workspace, folder)
        remove_for_good(folder)
    for child in root.iterdir():
        if child.name != PURGE_MARKER:
            remove_for_good(child)


def finish_purge(workspace: Path, project_id: str) -> None:
    """Remove the purge marker and the project folder, the last step after the rows are deleted.

    Args:
        workspace: Workspace folder.
        project_id: Project being purged.

    Raises:
        OSError: If another program keeps a file open.
    """
    remove_for_good(project_dir(workspace, project_id))
