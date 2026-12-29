"""Apply the result of a finished ``data.import`` activity: blobs first, then the rows in short steps.

The worker only describes what to store (``workers/import_data.py`` writes a manifest); the server does the
writing. ``finish_import`` copies the files into the blob store on a few threads (content-addressed, so
repeating it is harmless; one folder sync for the batch instead of one flush per file), then writes the task,
its items, video, groups and jobs through the single writer in steps of ``import_rows.CHUNK_ROWS`` items
(``tasks/import_rows.py``), so no step holds the writer for long. A blob is on disk before any row references
it, and the import becomes visible only in the last step. The task id is the activity id, so applying the same
result twice returns the existing task instead of creating a second one; a failed or interrupted apply leaves
no row behind (``import_rows.discard_import`` now, ``import_rows.sweep_unfinished_imports`` at the next
start).

An import "for prediction only" (decision 31, the ``predict_only`` activity parameter) marks every item it
adds, so they stay out of the measure set and out of Annotate's queue.

An import can also add to an existing task: the new items follow the last position of the task and fill new
jobs after its last one; the jobs and positions already there do not change. A marker row (an item group of
kind ``import_append`` whose id is the activity id) makes applying it twice harmless.

The parallel copy follows karemdm/continuous-learning (Apache-2.0, ``data/media/image_ingest.py``): files
prepared on a pool of threads, results taken in file order.
"""

import json
import logging
import shutil
from collections.abc import Callable
from concurrent.futures import Future
from contextlib import closing
from dataclasses import dataclass
from functools import partial
from pathlib import Path
from typing import Any

from sqlalchemy.orm import Session

from vision_workflow_builder.activities.models import Activity
from vision_workflow_builder.media.parallel import ordered_map
from vision_workflow_builder.projects.models import Clock
from vision_workflow_builder.storage.base import utc_now
from vision_workflow_builder.storage.blobs import BlobStore
from vision_workflow_builder.storage.writer import WriterQueue
from vision_workflow_builder.tasks.import_rows import (
    ImportPlan,
    ImportRequest,
    begin_import,
    complete_import,
    discard_import,
    invalid,
    pending_steps,
    prepare_import,
)
from vision_workflow_builder.tasks.importing import PREDICT_ONLY_PARAM
from vision_workflow_builder.tasks.models import NewTask, SourceKind

MANIFEST_VERSION = 1
STAGING_NAME = "staging"
TARGET_TASK_PARAM = "target_task_id"
"""Activity parameter that names the existing task an import adds to; absent for a new task."""
WRITE_TIMEOUT_SECONDS = 300.0
"""Longest wait for one writer step (one chunk takes a fraction of a second)."""
SKIPPED_SAMPLE_SIZE = 20
LOGGER = logging.getLogger(__name__)


@dataclass(frozen=True)
class AppliedImport:
    """Outcome of applying an import.

    Attributes:
        created: ``False`` when the task already existed (the result was applied before).
        task: The task and its jobs.
        skipped: Files left out, from the worker and from the blob step, each ``{path, reason, detail}``.
    """

    created: bool
    task: NewTask
    skipped: tuple[dict[str, str], ...]


def load_manifest(path: Path) -> dict[str, Any]:
    """Read and check the manifest written by the worker.

    Args:
        path: ``import_manifest.json`` of the activity.

    Returns:
        The decoded manifest.

    Raises:
        TaskError: With ``VALIDATION`` when the file is missing, not JSON, or has the wrong shape.
    """
    try:
        manifest = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as error:
        raise invalid(f"cannot read the import manifest: {error}") from error
    if not isinstance(manifest, dict) or manifest.get("version") != MANIFEST_VERSION:
        raise invalid("unsupported import manifest")
    if manifest.get("source_kind") not in (SourceKind.FOLDER, SourceKind.VIDEO):
        raise invalid("unknown source kind")
    if not isinstance(manifest.get("items"), list) or not isinstance(manifest.get("groups"), list):
        raise invalid("the manifest has no item list")
    if (manifest["source_kind"] == SourceKind.VIDEO) != isinstance(manifest.get("video"), dict):
        raise invalid("a video import needs exactly one video")
    return dict(manifest)


def store_file(blobs: BlobStore, path: Path, digest: str, size: int | None = None) -> bool:
    """Copy a file into the blob store unless it is already there, whole (runs on a pool thread).

    The file is written without its own flush; the caller syncs the batch once (``BlobStore.sync``).

    Args:
        blobs: Blob store.
        path: File to store.
        digest: SHA-256 the worker computed for it.
        size: Size the worker measured; a stored blob of another size is damaged and written again.

    Returns:
        ``True`` when the blob exists afterwards under ``digest``; ``False`` when the file changed.
    """
    if blobs.exists(digest, size):
        return True
    with path.open("rb") as handle:
        stored = blobs.put(handle, durable=False)
    if stored == digest:
        return True
    blobs.delete(stored)
    return False


def store_entry(blobs: BlobStore, staging: Path, entry: dict[str, Any]) -> dict[str, str] | None:
    """Store the file of one manifest item (runs on a pool thread).

    Args:
        blobs: Blob store.
        staging: Resolved staging folder; staged files must be inside it.
        entry: Manifest item.

    Returns:
        ``None`` when the blob is stored, otherwise why it is not: ``unsafe_path``, ``unreadable`` or
        ``changed``.
    """
    path = Path(entry["path"])
    if entry["staged"] and not path.resolve().is_relative_to(staging):
        return {"path": entry["path"], "reason": "unsafe_path", "detail": "outside staging"}
    try:
        stored = store_file(blobs, path, entry["sha256"], entry.get("size_bytes"))
    except OSError as error:
        return {"path": entry["path"], "reason": "unreadable", "detail": str(error)[:200]}
    if stored:
        return None
    return {"path": entry["path"], "reason": "changed", "detail": "modified during import"}


def store_blobs(
    blobs: BlobStore, manifest: dict[str, Any], activity_dir: Path
) -> tuple[list[int], list[dict[str, str]]]:
    """Store the video and every item file in the blob store, then sync the batch once.

    The items are copied on a few threads (``media/parallel.py``) and their outcomes taken in manifest order.

    Args:
        blobs: Blob store.
        manifest: Decoded manifest.
        activity_dir: Activity folder; staged files must be inside its staging folder.

    Returns:
        The indexes of the items that were stored and the files that could not be (missing,
        changed since they were hashed, or outside the staging folder).

    Raises:
        TaskError: With ``VALIDATION`` when the video file cannot be stored.
    """
    staging = (activity_dir / STAGING_NAME).resolve()
    video = manifest["video"]
    if video is not None:
        try:
            if not store_file(blobs, Path(video["path"]), video["sha256"], video.get("size_bytes")):
                raise invalid("the video changed while it was imported")
        except OSError as error:
            raise invalid(f"cannot store the video: {error}") from error
    entries: list[dict[str, Any]] = manifest["items"]
    kept: list[int] = []
    problems: list[dict[str, str]] = []
    with closing(ordered_map(partial(store_entry, blobs, staging), entries)) as outcomes:
        for index, problem in enumerate(outcomes):
            if problem is None:
                kept.append(index)
            else:
                problems.append(problem)
    stored = [entries[index]["sha256"] for index in kept]
    blobs.sync(stored if video is None else [video["sha256"], *stored])
    return kept, problems


def wait[T](writer: WriterQueue, step: Callable[[Session], T]) -> T:
    """Run one step in the single writer and wait for its commit.

    Args:
        writer: The single writer of the server.
        step: Write callable.

    Returns:
        What the step returned.
    """
    job: Future[T] = writer.submit(step)
    return job.result(timeout=WRITE_TIMEOUT_SECONDS)


def discard_quietly(writer: WriterQueue, plan: ImportPlan) -> None:
    """Remove the partial rows of a failed apply; when that fails too, the next server start does it.

    Args:
        writer: The single writer of the server.
        plan: The plan whose rows are removed.
    """
    try:
        wait(writer, partial(discard_import, plan=plan))
    except Exception:
        activity_id = plan.request.activity_id
        LOGGER.warning("could not remove the partial rows of import %s", activity_id, exc_info=True)


def write_rows(writer: WriterQueue, request: ImportRequest, clock: Clock = utc_now) -> tuple[NewTask, bool]:
    """Write the rows of an import through the writer: prepare (here), begin, one step per chunk, complete.

    Each chunk waits for the commit of the one before, so the writer runs other work between them. When a step
    fails, the partial rows are removed before the error goes on.

    Args:
        writer: The single writer of the server.
        request: What to apply.
        clock: Source of the current time.

    Returns:
        The task with the jobs this import created, and whether they were created now (``False`` when the same
        result was applied before).
    """
    prepared = prepare_import(request, clock)
    begun = wait(writer, partial(begin_import, prepared=prepared))
    if isinstance(begun, NewTask):
        return begun, False
    try:
        for step in pending_steps(begun):
            wait(writer, step)
        return wait(writer, partial(complete_import, plan=begun)), True
    except BaseException:
        discard_quietly(writer, begun)
        raise


def apply_in_session(
    session: Session, request: ImportRequest, clock: Clock = utc_now
) -> tuple[NewTask, bool]:
    """Apply an import in one session, every step in a row (tests and small callers; no writer involved).

    Args:
        session: Write session; the caller commits.
        request: What to apply.
        clock: Source of the current time.

    Returns:
        The task with the jobs this import created, and whether they were created now.
    """
    begun = begin_import(session, prepare_import(request, clock))
    if isinstance(begun, NewTask):
        return begun, False
    for step in pending_steps(begun):
        step(session)
    return complete_import(session, begun), True


def finish_import(
    writer: WriterQueue,
    blobs: BlobStore,
    project_id: str,
    activity_id: str,
    activity_dir: Path,
    result: dict[str, Any],
    target_task_id: str | None = None,
    predict_only: bool = False,
    clock: Clock = utc_now,
) -> AppliedImport:
    """Turn the result of a done ``data.import`` activity into a task.

    Safe to repeat: blobs are content-addressed and the task id is the activity id. The staging folder
    is deleted once the task exists.

    Args:
        writer: The single writer of the server.
        blobs: Blob store.
        project_id: Project that owns the task.
        activity_id: Identifier of the activity (becomes the task id).
        activity_dir: Folder of the activity, holding the manifest and the staged frames.
        result: Result payload of the activity (``manifest`` names the manifest file).
        target_task_id: Existing task to add the items to; ``None`` creates a new task.
        predict_only: Whether the items are imported for prediction only (decision 31).
        clock: Source of the current time.

    Returns:
        The outcome, including the files that were skipped; for an added import ``task`` holds the jobs
        it added.

    Raises:
        TaskError: With ``VALIDATION`` when the manifest is unusable or no item could be stored,
            ``TASK_NOT_FOUND`` when the target task is not in the project.
        ProjectError: When the project is missing or archived.
    """
    manifest = load_manifest(activity_dir / Path(str(result.get("manifest", ""))).name)
    kept, problems = store_blobs(blobs, manifest, activity_dir)
    if not kept:
        raise invalid("no item of the import could be stored")
    request = ImportRequest(project_id, activity_id, manifest, kept, target_task_id, predict_only)
    created, was_new = write_rows(writer, request, clock)
    shutil.rmtree(activity_dir / STAGING_NAME, ignore_errors=True)
    skipped = tuple(manifest["skipped"] + problems)
    return AppliedImport(was_new, created, skipped)


def finalise_import(
    writer: WriterQueue, blobs: BlobStore, activities_dir: Path, activity: Activity, result: dict[str, Any]
) -> dict[str, Any]:
    """Apply a done ``data.import`` activity and build the result the activity stores.

    This is the runner's finaliser of the kind (bind the first three arguments with ``functools.partial``).

    Args:
        writer: The single writer of the server.
        blobs: Blob store.
        activities_dir: Parent folder of the activity folders.
        activity: The activity whose worker said ``done``.
        result: Result the worker sent (``manifest`` names the manifest file).

    Returns:
        ``{"task_id", "items", "jobs", "skipped", "skipped_sample"}``; for an import into an existing task
        ``task_id`` is that task, ``items`` its total and ``jobs`` the jobs added.

    Raises:
        TaskError: With ``VALIDATION`` when the activity has no project or the manifest is unusable.
        ProjectError: When the project is missing or archived.
    """
    if activity.project_id is None:
        raise invalid("the import activity has no project")
    target = activity.params.get(TARGET_TASK_PARAM)
    applied = finish_import(
        writer,
        blobs,
        activity.project_id,
        activity.id,
        activities_dir / activity.id,
        result,
        target_task_id=target if isinstance(target, str) and target else None,
        predict_only=activity.params.get(PREDICT_ONLY_PARAM) is True,
    )
    return {
        "task_id": applied.task.task.id,
        "items": applied.task.task.item_count,
        "jobs": len(applied.task.jobs),
        "skipped": len(applied.skipped),
        "skipped_sample": [
            {"path": entry["path"], "reason": entry["reason"]}
            for entry in applied.skipped[:SKIPPED_SAMPLE_SIZE]
        ],
    }
