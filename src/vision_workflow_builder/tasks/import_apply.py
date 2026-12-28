"""Apply the result of a finished ``data.import`` activity: blobs first, then one database commit.

The worker only describes what to store (``workers/import_data.py`` writes a manifest); the server
does the writing. ``finish_import`` copies the files into the blob store (content-addressed, so
repeating it is harmless), then submits one write to the single writer that creates the task, its
items, video, groups and jobs. The task id is the activity id, so applying the same result twice
returns the existing task instead of creating a second one.

An import "for prediction only" (decision 31, the ``predict_only`` activity parameter) marks every item it
adds, so they stay out of the measure set and out of Annotate's queue.

An import can also add to an existing task (``apply_append``): the new items follow the last position of the
task and fill new jobs after its last one; the jobs and positions already there do not change. A marker row
(an item group of kind ``import_append`` whose id is the activity id) makes applying it twice harmless.
"""

import json
import shutil
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from vision_workflow_builder.activities.models import Activity
from vision_workflow_builder.projects.revision import bump_store_revision
from vision_workflow_builder.storage.blobs import BlobStore
from vision_workflow_builder.storage.ids import new_id
from vision_workflow_builder.storage.project_tables import Item, ItemGroup, ItemGroupMember, Job, Task, Video
from vision_workflow_builder.storage.writer import WriterQueue
from vision_workflow_builder.tasks.errors import TaskError, TaskErrorCode
from vision_workflow_builder.tasks.importing import PREDICT_ONLY_PARAM
from vision_workflow_builder.tasks.models import ItemKind, ItemSpec, NewTask, SourceKind, VideoSpec
from vision_workflow_builder.tasks.service import TaskService, end_of_task
from vision_workflow_builder.tasks.splitting import order_items
from vision_workflow_builder.tasks.views import job_view, task_view

MANIFEST_VERSION = 1
STAGING_NAME = "staging"
VIDEO_KEY = "video"
NEAR_DUPLICATE_KIND = "near_duplicate"
VIDEO_GROUP_KIND = "video"
APPEND_MARKER_KIND = "import_append"
TARGET_TASK_PARAM = "target_task_id"
"""Activity parameter that names the existing task an import adds to; absent for a new task."""
WRITE_TIMEOUT_SECONDS = 300.0
SKIPPED_SAMPLE_SIZE = 20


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


def invalid(detail: str) -> TaskError:
    """Build the error for a manifest that cannot be used.

    Args:
        detail: What is wrong.

    Returns:
        The error, ready to raise.
    """
    return TaskError(TaskErrorCode.VALIDATION, detail, {"field": "manifest"})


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


def store_file(blobs: BlobStore, path: Path, digest: str) -> bool:
    """Copy a file into the blob store unless it is already there.

    Args:
        blobs: Blob store.
        path: File to store.
        digest: SHA-256 the worker computed for it.

    Returns:
        ``True`` when the blob exists afterwards under ``digest``; ``False`` when the file changed.
    """
    if blobs.exists(digest):
        return True
    with path.open("rb") as handle:
        stored = blobs.put(handle)
    if stored == digest:
        return True
    blobs.delete(stored)
    return False


def store_blobs(
    blobs: BlobStore, manifest: dict[str, Any], activity_dir: Path
) -> tuple[list[int], list[dict[str, str]]]:
    """Store the video and every item file in the blob store.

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
    problems: list[dict[str, str]] = []
    video = manifest["video"]
    if video is not None:
        try:
            if not store_file(blobs, Path(video["path"]), video["sha256"]):
                raise invalid("the video changed while it was imported")
        except OSError as error:
            raise invalid(f"cannot store the video: {error}") from error
    kept: list[int] = []
    for index, entry in enumerate(manifest["items"]):
        path = Path(entry["path"])
        if entry["staged"] and not path.resolve().is_relative_to(staging):
            problems.append({"path": entry["path"], "reason": "unsafe_path", "detail": "outside staging"})
            continue
        try:
            stored = store_file(blobs, path, entry["sha256"])
        except OSError as error:
            problems.append({"path": entry["path"], "reason": "unreadable", "detail": str(error)[:200]})
            continue
        if stored:
            kept.append(index)
        else:
            problems.append({"path": entry["path"], "reason": "changed", "detail": "modified during import"})
    return kept, problems


def item_spec(entry: dict[str, Any], *, predict_only: bool = False) -> ItemSpec:
    """Build the item input of ``TaskService.create_task`` from a manifest entry.

    Args:
        entry: Manifest item.
        predict_only: Whether the item is imported for prediction only.

    Returns:
        The item spec.
    """
    is_frame = entry["frame_index"] is not None
    return ItemSpec(
        kind=ItemKind.FRAME if is_frame else ItemKind.IMAGE,
        blob_hash=entry["sha256"],
        size_bytes=entry["size_bytes"],
        source_name=entry["source_name"],
        source_path=entry["source_path"],
        video_key=VIDEO_KEY if is_frame else None,
        frame_index=entry["frame_index"],
        timestamp_seconds=entry["timestamp_seconds"],
        predict_only=predict_only,
    )


def existing_import(session: Session, project_id: str, task_id: str) -> NewTask | None:
    """Find the task an earlier application of the same result created.

    Args:
        session: Write session.
        project_id: Project the import is for.
        task_id: Task id, equal to the activity id.

    Returns:
        The task and its jobs, or ``None`` when it does not exist yet.

    Raises:
        TaskError: With ``VALIDATION`` when the id belongs to a task of another project.
    """
    task = session.get(Task, task_id)
    if task is None:
        return None
    if task.project_id != project_id:
        raise invalid("this import already created a task in another project")
    jobs = session.scalars(select(Job).where(Job.task_id == task_id).order_by(Job.sequence)).all()
    return NewTask(task_view(task), tuple(job_view(job) for job in jobs))


def add_groups(
    session: Session,
    project_id: str,
    task_id: str,
    manifest: dict[str, Any],
    positions: dict[int, int],
    video_id: str | None,
    first_position: int = 0,
) -> None:
    """Create the video group and the near-duplicate groups of the items an import added to a task.

    Args:
        session: Write session.
        project_id: Project owning the groups.
        task_id: The task.
        manifest: Decoded manifest.
        positions: Task position of each kept manifest item index.
        video_id: Id of the video row, or ``None`` for a folder.
        first_position: Position of the first item this import added (0 for a new task); the video group
            holds only the items from there on.
    """
    ids = {
        position: item_id
        for position, item_id in session.execute(
            select(Item.position, Item.id).where(Item.task_id == task_id)
        )
    }
    planned: list[tuple[str, dict[str, Any], list[str]]] = []
    if video_id is not None:
        everything = [ids[position] for position in sorted(ids) if position >= first_position]
        planned.append((VIDEO_GROUP_KIND, {"video_id": video_id, "task_id": task_id}, everything))
    parameters = {"method": "dhash", "max_distance": manifest["near_duplicate_distance"], "task_id": task_id}
    for group in manifest["groups"]:
        kept = sorted(positions[index] for index in group if index in positions)
        if len(kept) > 1:
            planned.append((NEAR_DUPLICATE_KIND, parameters, [ids[position] for position in kept]))
    for kind, group_parameters, item_ids in planned:
        row = ItemGroup(id=new_id(), project_id=project_id, kind=kind, name=None, parameters=group_parameters)
        session.add(row)
        session.flush()
        session.add_all(ItemGroupMember(group_id=row.id, item_id=item_id) for item_id in item_ids)


def plan_items(
    manifest: dict[str, Any], kept: Sequence[int], *, predict_only: bool = False
) -> tuple[list[ItemSpec], list[VideoSpec], dict[int, int]]:
    """Turn the kept manifest items into item specs, and find the position each gets in its batch.

    Args:
        manifest: Decoded manifest.
        kept: Indexes of the manifest items whose files were stored.
        predict_only: Whether the items are imported for prediction only.

    Returns:
        The item specs, the source videos (none for a folder) and the batch position (from 0, after
        ``order_items``) of each kept manifest index.
    """
    specs = [item_spec(manifest["items"][index], predict_only=predict_only) for index in kept]
    place = {id(spec): position for position, spec in enumerate(order_items(specs))}
    positions = {index: place[id(spec)] for index, spec in zip(kept, specs, strict=True)}
    video = manifest["video"]
    videos = (
        [
            VideoSpec(
                VIDEO_KEY,
                video["sha256"],
                video["size_bytes"],
                video["source_name"],
                video["duration_seconds"],
            )
        ]
        if video is not None
        else []
    )
    return specs, videos, positions


def apply_import(
    session: Session,
    project_id: str,
    task_id: str,
    manifest: dict[str, Any],
    kept: Sequence[int],
    service: TaskService,
    *,
    predict_only: bool = False,
) -> tuple[NewTask, bool]:
    """Create the task of an import in the write session, once, and bump the store revision of the project.

    Args:
        session: Write session (the single writer's).
        project_id: Project that owns the task; it must be active.
        task_id: Identifier of the task, the activity id.
        manifest: Decoded manifest.
        kept: Indexes of the manifest items whose files were stored.
        service: Task service that creates the task.
        predict_only: Whether the items are imported for prediction only.

    Returns:
        The task with its jobs, and whether it was created now (``False`` for a repeated apply).

    Raises:
        TaskError: With ``VALIDATION`` when nothing is left to import or the id belongs to another project.
        ProjectError: When the project is missing or archived.
    """
    existing = existing_import(session, project_id, task_id)
    if existing is not None:
        return existing, False
    specs, videos, place = plan_items(manifest, kept, predict_only=predict_only)
    created = service.create_task(
        session,
        project_id,
        manifest["name"],
        SourceKind(manifest["source_kind"]),
        specs,
        videos,
        manifest["job_size"],
        task_id=task_id,
    )
    video_id = session.scalars(select(Video.id).where(Video.task_id == task_id)).first()
    add_groups(session, project_id, task_id, manifest, place, video_id)
    bump_store_revision(session, project_id)
    return created, True


def apply_append(
    session: Session,
    project_id: str,
    activity_id: str,
    target_task_id: str,
    manifest: dict[str, Any],
    kept: Sequence[int],
    service: TaskService,
    *,
    predict_only: bool = False,
) -> tuple[NewTask, bool]:
    """Add the items of an import at the end of an existing task, once, and bump the store revision.

    Args:
        session: Write session (the single writer's).
        project_id: Project that owns the task; it must be active.
        activity_id: Identifier of the activity; it names the marker that makes a repeated apply harmless.
        target_task_id: Task to add to.
        manifest: Decoded manifest.
        kept: Indexes of the manifest items whose files were stored.
        service: Task service that adds the items.
        predict_only: Whether the added items are imported for prediction only.

    Returns:
        The task and the jobs this import added, and whether they were added now (``False`` for a
        repeated apply).

    Raises:
        TaskError: With ``TASK_NOT_FOUND`` when the task is not in the project, ``VALIDATION`` when nothing
            is left to import or the activity id belongs to another group.
        ProjectError: When the project is missing or archived.
    """
    task = session.get(Task, target_task_id)
    if task is None or task.project_id != project_id:
        raise TaskError(
            TaskErrorCode.TASK_NOT_FOUND, f"task {target_task_id} does not exist", {"task_id": target_task_id}
        )
    marker = session.get(ItemGroup, activity_id)
    if marker is not None:
        if marker.kind != APPEND_MARKER_KIND or marker.parameters.get("task_id") != target_task_id:
            raise invalid("this import already ran for another task")
        count = int(marker.parameters["jobs"])
        jobs = session.scalars(
            select(Job).where(Job.task_id == target_task_id).order_by(Job.sequence.desc()).limit(count)
        ).all()
        return NewTask(task_view(task), tuple(job_view(job) for job in reversed(jobs))), False
    specs, videos, place = plan_items(manifest, kept, predict_only=predict_only)
    first_position, _ = end_of_task(session, target_task_id)
    added = service.append_items(session, target_task_id, specs, videos)
    video_id = session.scalar(
        select(Item.video_id).where(Item.task_id == target_task_id, Item.position == first_position)
    )
    add_groups(
        session,
        project_id,
        target_task_id,
        manifest,
        {index: first_position + position for index, position in place.items()},
        video_id,
        first_position,
    )
    session.add(
        ItemGroup(
            id=activity_id,
            project_id=project_id,
            kind=APPEND_MARKER_KIND,
            name=None,
            parameters={"task_id": target_task_id, "jobs": len(added.jobs)},
        )
    )
    bump_store_revision(session, project_id)
    return added, True


def finish_import(
    writer: WriterQueue,
    blobs: BlobStore,
    project_id: str,
    activity_id: str,
    activity_dir: Path,
    result: dict[str, Any],
    service: TaskService | None = None,
    target_task_id: str | None = None,
    predict_only: bool = False,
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
        service: Task service; a default one when omitted.
        target_task_id: Existing task to add the items to; ``None`` creates a new task.
        predict_only: Whether the items are imported for prediction only (decision 31).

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
    tasks = service or TaskService()
    if target_task_id is None:
        job = writer.submit(
            lambda session: apply_import(
                session, project_id, activity_id, manifest, kept, tasks, predict_only=predict_only
            )
        )
    else:
        job = writer.submit(
            lambda session: apply_append(
                session,
                project_id,
                activity_id,
                target_task_id,
                manifest,
                kept,
                tasks,
                predict_only=predict_only,
            )
        )
    created, was_new = job.result(timeout=WRITE_TIMEOUT_SECONDS)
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
