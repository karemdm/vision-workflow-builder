"""Write the rows of an import in short steps: prepare, begin, chunks, complete (or discard).

An import of 100,000 images written in one ORM transaction holds the single writer for minutes. Here the rows
are written with SQLAlchemy Core inserts in short steps, each its own writer task, so other writes run between
them:

1. ``prepare_import`` (no database, on the caller's thread) checks the items and builds every row with its
   id.
2. ``begin_import`` removes what an interrupted earlier try of the same import left, and creates the task row
   (a new task starts with ``item_count = 0``) and the video row.
3. ``pending_steps`` lists the chunk steps: ``CHUNK_ROWS`` items at a time, then ``CHUNK_ROWS`` group members
   at a time (each group row goes with its first member).
4. ``complete_import`` inserts the jobs, sets ``item_count`` and bumps the store revision, in one step: the
   import becomes visible only here.

The rule that makes partial rows harmless and easy to find, with no schema change: **the items of a task are
the rows below its ``item_count``**. A task with ``item_count = 0`` is an import that never completed (a task
always has at least one item), and items at or past ``item_count`` were added by an append that never
completed. Task lists and item lists show only completed rows. Groups of an import always have members, so a
``video`` or ``near_duplicate`` group without members is a leftover too. ``discard_import`` removes the
partial rows of one plan when an apply fails; ``sweep_unfinished_imports`` removes every leftover at server
start (after a crash or a stop during the apply), and ``begin_import`` does it for the task it is about to
write. The task id is the activity id (new task) and an append leaves a marker group named by the activity id,
so applying the same result twice changes nothing.

Pending rows are collected and committed in batches as in karemdm/activelabel (Apache-2.0,
``images/ingest.py``: ``_Ingester.flush``), adapted here to SQL chunks through the single writer.
"""

from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import datetime
from functools import partial
from typing import Any, cast

from sqlalchemy import Table, delete, exists, insert, select
from sqlalchemy.orm import Session

from vision_workflow_builder.projects.models import Clock
from vision_workflow_builder.projects.revision import bump_store_revision
from vision_workflow_builder.projects.service import load_active_project
from vision_workflow_builder.projects.validation import clean_name
from vision_workflow_builder.storage.base import Base, utc_now
from vision_workflow_builder.storage.ids import new_id
from vision_workflow_builder.storage.project_tables import Item, ItemGroup, ItemGroupMember, Job, Task, Video
from vision_workflow_builder.tasks.errors import TaskError, TaskErrorCode
from vision_workflow_builder.tasks.models import JOB_SIZE, ItemKind, ItemSpec, NewTask, SourceKind, VideoSpec
from vision_workflow_builder.tasks.service import end_of_task
from vision_workflow_builder.tasks.splitting import order_items, segment_key, split_into_jobs
from vision_workflow_builder.tasks.task_bytes import refresh_task_bytes
from vision_workflow_builder.tasks.transitions import INITIAL_STATUS
from vision_workflow_builder.tasks.validation import check_new_task
from vision_workflow_builder.tasks.views import job_view, task_view

CHUNK_ROWS = 5000
"""Rows per writer step: a fraction of a second of the writer each."""
DELETE_BATCH = 500
"""Ids per ``IN`` list when group rows are removed."""
VIDEO_KEY = "video"
NEAR_DUPLICATE_KIND = "near_duplicate"
VIDEO_GROUP_KIND = "video"
IMPORT_GROUP_KINDS = (NEAR_DUPLICATE_KIND, VIDEO_GROUP_KIND)
APPEND_MARKER_KIND = "import_append"

Step = Callable[[Session], int]
"""One chunk step: receives the write session, returns the number of rows it inserted."""


@dataclass(frozen=True)
class ImportRequest:
    """What to apply: the manifest of a done import and where it goes.

    Attributes:
        project_id: Project that owns the task.
        activity_id: The import activity; the id of a new task, or of the marker of an append.
        manifest: Decoded manifest (``import_apply.load_manifest``).
        kept: Indexes of the manifest items whose files are in the blob store.
        target_task_id: Existing task to add to; ``None`` creates a new task.
        predict_only: Whether the items are imported for prediction only (decision 31).
    """

    project_id: str
    activity_id: str
    manifest: dict[str, Any]
    kept: Sequence[int]
    target_task_id: str | None = None
    predict_only: bool = False

    @property
    def task_id(self) -> str:
        """Return the task the items go to.

        Returns:
            The target task, or the activity id for a new task.
        """
        return self.target_task_id or self.activity_id


@dataclass(frozen=True)
class PlannedGroup:
    """A group an import creates.

    Attributes:
        id: New group id.
        kind: ``video`` or ``near_duplicate``.
        parameters: Source parameters of the group.
        first_member: Index in ``PreparedImport.members`` of its first member (the step that inserts that
            member inserts the group row first).
    """

    id: str
    kind: str
    parameters: dict[str, Any]
    first_member: int


@dataclass(frozen=True)
class PreparedImport:
    """Every row of an import, built before the database is touched.

    Attributes:
        request: The request.
        videos: Source videos (none for a folder).
        video_ids: The new id of each video by its manifest key.
        rows: Item rows in task order; ``position`` counts from 0 within the import.
        keys: Segment key of each row (see ``splitting.segment_key``), for the jobs.
        groups: Groups to create.
        members: ``(group_id, item_id)`` of every group member, group after group.
        now: Creation time of every row.
    """

    request: ImportRequest
    videos: tuple[VideoSpec, ...]
    video_ids: dict[str, str]
    rows: tuple[dict[str, Any], ...]
    keys: tuple[str | None, ...]
    groups: tuple[PlannedGroup, ...]
    members: tuple[tuple[str, str], ...]
    now: datetime


@dataclass(frozen=True)
class ImportPlan:
    """A prepared import placed in its task by ``begin_import``.

    Attributes:
        prepared: The rows.
        first_position: Position of the first item in the task.
        first_sequence: Sequence of the first job to create.
        job_size: Items per job.
    """

    prepared: PreparedImport
    first_position: int
    first_sequence: int
    job_size: int

    @property
    def request(self) -> ImportRequest:
        """Return the request of the plan.

        Returns:
            The request.
        """
        return self.prepared.request


def table_of(model: type[Base]) -> Table:
    """Return the Core table of a mapped class, for bulk inserts without the ORM unit of work.

    Args:
        model: Mapped class.

    Returns:
        Its table.
    """
    return cast(Table, model.__table__)


def invalid(detail: str) -> TaskError:
    """Build the error for a manifest that cannot be used.

    Args:
        detail: What is wrong.

    Returns:
        The error, ready to raise.
    """
    return TaskError(TaskErrorCode.VALIDATION, detail, {"field": "manifest"})


def item_spec(entry: dict[str, Any], *, predict_only: bool = False) -> ItemSpec:
    """Build the item input of a task from a manifest entry.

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


def plan_items(
    manifest: dict[str, Any], kept: Sequence[int], *, predict_only: bool = False
) -> tuple[list[ItemSpec], list[VideoSpec], dict[int, int]]:
    """Turn the kept manifest items into item specs in task order, and find the place of each in that order.

    Args:
        manifest: Decoded manifest.
        kept: Indexes of the manifest items whose files were stored.
        predict_only: Whether the items are imported for prediction only.

    Returns:
        The item specs in task order (``order_items``), the source videos (none for a folder) and the place
        (from 0) of each kept manifest index.
    """
    specs = [item_spec(manifest["items"][index], predict_only=predict_only) for index in kept]
    ordered = order_items(specs)
    place = {id(spec): position for position, spec in enumerate(ordered)}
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
    return ordered, videos, positions


def item_rows(
    task_id: str, specs: Sequence[ItemSpec], video_ids: dict[str, str], now: datetime
) -> tuple[dict[str, Any], ...]:
    """Build the item rows of an import with new ids; ``position`` counts from 0 within the import.

    Args:
        task_id: Task the items go to.
        specs: Items in task order.
        video_ids: The identifier of each video by its manifest key.
        now: Creation time.

    Returns:
        One row per item, in order.
    """
    return tuple(
        {
            "id": new_id(),
            "task_id": task_id,
            "kind": spec.kind.value,
            "position": offset,
            "blob_hash": spec.blob_hash,
            "size_bytes": spec.size_bytes,
            "source_path": spec.source_path,
            "source_name": spec.source_name,
            "video_id": video_ids.get(spec.video_key) if spec.video_key is not None else None,
            "frame_index": spec.frame_index,
            "timestamp_seconds": spec.timestamp_seconds,
            "predict_only": spec.predict_only,
            "created_at": now,
            "updated_at": now,
        }
        for offset, spec in enumerate(specs)
    )


def plan_groups(
    request: ImportRequest, rows: Sequence[dict[str, Any]], places: dict[int, int], video_ids: dict[str, str]
) -> tuple[tuple[PlannedGroup, ...], tuple[tuple[str, str], ...]]:
    """Plan the video group and the near-duplicate groups of the items an import adds.

    Args:
        request: The request (its manifest holds the near-duplicate groups by manifest index).
        rows: The item rows, in order.
        places: Place in ``rows`` of each kept manifest index.
        video_ids: The identifier of each video by its manifest key.

    Returns:
        The groups and their members, group after group.
    """
    planned: list[tuple[str, dict[str, Any], list[str]]] = []
    if VIDEO_KEY in video_ids:
        parameters = {"video_id": video_ids[VIDEO_KEY], "task_id": request.task_id}
        planned.append((VIDEO_GROUP_KIND, parameters, [row["id"] for row in rows]))
    manifest = request.manifest
    parameters = {
        "method": "dhash",
        "max_distance": manifest["near_duplicate_distance"],
        "task_id": request.task_id,
    }
    for group in manifest["groups"]:
        kept = sorted(places[index] for index in group if index in places)
        if len(kept) > 1:
            planned.append((NEAR_DUPLICATE_KIND, parameters, [rows[place]["id"] for place in kept]))
    groups: list[PlannedGroup] = []
    members: list[tuple[str, str]] = []
    for kind, group_parameters, item_ids in planned:
        group = PlannedGroup(new_id(), kind, group_parameters, len(members))
        groups.append(group)
        members.extend((group.id, item_id) for item_id in item_ids)
    return tuple(groups), tuple(members)


def prepare_import(request: ImportRequest, clock: Clock = utc_now) -> PreparedImport:
    """Check the items of an import and build all of its rows, without the database.

    Args:
        request: What to apply.
        clock: Source of the current time.

    Returns:
        The rows, ready for ``begin_import``.

    Raises:
        TaskError: With ``VALIDATION`` when nothing is left to import or the items are not valid.
    """
    specs, videos, places = plan_items(request.manifest, request.kept, predict_only=request.predict_only)
    # An append keeps the job size of its task, checked when that task was created.
    job_size = request.manifest["job_size"] if request.target_task_id is None else JOB_SIZE
    check_new_task(specs, videos, job_size)
    now = clock()
    video_ids = {video.key: new_id() for video in videos}
    rows = item_rows(request.task_id, specs, video_ids, now)
    groups, members = plan_groups(request, rows, places, video_ids)
    return PreparedImport(
        request=request,
        videos=tuple(videos),
        video_ids=video_ids,
        rows=rows,
        keys=tuple(segment_key(spec) for spec in specs),
        groups=groups,
        members=members,
        now=now,
    )


def task_with_jobs(session: Session, task: Task, first_sequence: int = 0) -> NewTask:
    """Build the outcome of an import: the task and its jobs from ``first_sequence``.

    Args:
        session: Database session.
        task: Task row.
        first_sequence: First job to include (the jobs an append added start after the old ones).

    Returns:
        The task and those jobs in order.
    """
    jobs = session.scalars(
        select(Job).where(Job.task_id == task.id, Job.sequence >= first_sequence).order_by(Job.sequence)
    ).all()
    return NewTask(task_view(task), tuple(job_view(job) for job in jobs))


def discard_beyond(session: Session, task: Task) -> None:
    """Remove what an unfinished import left in a task: items at or past ``item_count``, unused videos.

    Args:
        session: Write session.
        task: Task row (a completed one; an unfinished new task is deleted as a whole instead).
    """
    session.execute(delete(Item).where(Item.task_id == task.id, Item.position >= task.item_count))
    used = exists().where(Item.video_id == Video.id)
    session.execute(delete(Video).where(Video.task_id == task.id, ~used))


def discard_empty_groups(session: Session) -> None:
    """Remove the import groups left without members (their items were removed).

    Args:
        session: Write session.
    """
    has_members = exists().where(ItemGroupMember.group_id == ItemGroup.id)
    session.execute(delete(ItemGroup).where(ItemGroup.kind.in_(IMPORT_GROUP_KINDS), ~has_members))


def open_new_task(session: Session, prepared: PreparedImport) -> NewTask | Task:
    """Find the task of an earlier apply of a new-task import, or create its row (``item_count = 0``).

    An unfinished task of an earlier try is deleted (its rows cascade) and created again.

    Args:
        session: Write session.
        prepared: The rows (no target task).

    Returns:
        The completed task of an earlier apply, or the new, still empty task row.

    Raises:
        TaskError: With ``VALIDATION`` when the id belongs to a task of another project.
        ProjectError: When the project is missing or archived, or the name is invalid.
    """
    request = prepared.request
    task = session.get(Task, request.activity_id)
    if task is not None:
        if task.project_id != request.project_id:
            raise invalid("this import already created a task in another project")
        if task.item_count > 0:
            return task_with_jobs(session, task)
        session.delete(task)
        session.flush()
        discard_empty_groups(session)
    load_active_project(session, request.project_id)
    manifest = request.manifest
    task = Task(
        id=request.activity_id,
        project_id=request.project_id,
        name=clean_name(manifest["name"], "task"),
        source_kind=SourceKind(manifest["source_kind"]).value,
        job_size=manifest["job_size"],
        item_count=0,
        created_at=prepared.now,
        updated_at=prepared.now,
    )
    session.add(task)
    session.flush()
    return task


def open_target_task(session: Session, request: ImportRequest) -> NewTask | Task:
    """Find the outcome of an earlier apply of an append, or clean the target task for this one.

    Args:
        session: Write session.
        request: The request (with a target task).

    Returns:
        The task and the jobs an earlier apply added, or the target task row, without leftovers.

    Raises:
        TaskError: With ``TASK_NOT_FOUND`` when the task is not in the project (or never completed),
            ``VALIDATION`` when the activity id belongs to another group.
        ProjectError: When the project is missing or archived.
    """
    target = request.task_id
    task = session.get(Task, target)
    if task is None or task.project_id != request.project_id or task.item_count == 0:
        raise TaskError(TaskErrorCode.TASK_NOT_FOUND, f"task {target} does not exist", {"task_id": target})
    marker = session.get(ItemGroup, request.activity_id)
    if marker is not None:
        if marker.kind != APPEND_MARKER_KIND or marker.parameters.get("task_id") != target:
            raise invalid("this import already ran for another task")
        count = int(marker.parameters["jobs"])
        last = session.scalar(select(Job.sequence).where(Job.task_id == target).order_by(Job.sequence.desc()))
        return task_with_jobs(session, task, (last or 0) + 1 - count)
    load_active_project(session, task.project_id)
    discard_beyond(session, task)
    discard_empty_groups(session)
    return task


def begin_import(session: Session, prepared: PreparedImport) -> NewTask | ImportPlan:
    """First writer step: clean leftovers, create the task and video rows, and place the items in the task.

    Args:
        session: Write session (the single writer's).
        prepared: The rows of ``prepare_import``.

    Returns:
        The outcome of an earlier apply of the same result (nothing to do), or the plan of the next steps.

    Raises:
        TaskError: With ``VALIDATION`` when the id belongs to another project or group; ``TASK_NOT_FOUND``
            when the target task is not in the project.
        ProjectError: When the project is missing or archived.
    """
    request = prepared.request
    opened = (
        open_new_task(session, prepared)
        if request.target_task_id is None
        else open_target_task(session, request)
    )
    if isinstance(opened, NewTask):
        return opened
    first_position, first_sequence = end_of_task(session, opened.id)
    if prepared.videos:
        session.execute(
            insert(table_of(Video)),
            [
                {
                    "id": prepared.video_ids[video.key],
                    "task_id": opened.id,
                    "blob_hash": video.blob_hash,
                    "size_bytes": video.size_bytes,
                    "source_name": video.source_name,
                    "duration_seconds": video.duration_seconds,
                    "created_at": prepared.now,
                    "updated_at": prepared.now,
                }
                for video in prepared.videos
            ],
        )
    return ImportPlan(prepared, first_position, first_sequence, opened.job_size)


def insert_chunk(session: Session, plan: ImportPlan, start: int) -> int:
    """Insert the items of a plan from ``start``, at most ``CHUNK_ROWS`` of them, at their task position.

    Args:
        session: Write session (the single writer's).
        plan: The plan of ``begin_import``.
        start: Index in the rows of the first item of the chunk.

    Returns:
        The number of items inserted.
    """
    offset = plan.first_position
    chunk = [
        {**row, "position": offset + row["position"]}
        for row in plan.prepared.rows[start : start + CHUNK_ROWS]
    ]
    if chunk:
        session.execute(insert(table_of(Item)), chunk)
    return len(chunk)


def insert_members(session: Session, plan: ImportPlan, start: int) -> int:
    """Insert the group members of a plan from ``start``, at most ``CHUNK_ROWS``, with the groups they open.

    Args:
        session: Write session (the single writer's).
        plan: The plan of ``begin_import``.
        start: Index in the members of the first member of the chunk.

    Returns:
        The number of members inserted.
    """
    prepared = plan.prepared
    stop = start + CHUNK_ROWS
    opened = [group for group in prepared.groups if start <= group.first_member < stop]
    if opened:
        session.execute(
            insert(table_of(ItemGroup)),
            [
                {
                    "id": group.id,
                    "project_id": plan.request.project_id,
                    "kind": group.kind,
                    "name": None,
                    "parameters": group.parameters,
                    "created_at": prepared.now,
                    "updated_at": prepared.now,
                }
                for group in opened
            ],
        )
    members = [
        {"group_id": group_id, "item_id": item_id} for group_id, item_id in prepared.members[start:stop]
    ]
    if members:
        session.execute(insert(table_of(ItemGroupMember)), members)
    return len(members)


def pending_steps(plan: ImportPlan) -> list[Step]:
    """List the chunk steps between ``begin_import`` and ``complete_import``, in order.

    Args:
        plan: The plan of ``begin_import``.

    Returns:
        One step per ``CHUNK_ROWS`` items, then one per ``CHUNK_ROWS`` group members.
    """
    prepared = plan.prepared
    items: list[Step] = [
        partial(insert_chunk, plan=plan, start=start) for start in range(0, len(prepared.rows), CHUNK_ROWS)
    ]
    members: list[Step] = [
        partial(insert_members, plan=plan, start=start)
        for start in range(0, len(prepared.members), CHUNK_ROWS)
    ]
    return items + members


def complete_import(session: Session, plan: ImportPlan) -> NewTask:
    """Last writer step: create the jobs, count the items and blob bytes of the task, bump the store revision.

    Args:
        session: Write session (the single writer's).
        plan: The plan of ``begin_import``, every pending step done.

    Returns:
        The task and the jobs this import created.

    Raises:
        TaskError: With ``TASK_NOT_FOUND`` when the task was deleted meanwhile.
        ProjectError: When the project was archived meanwhile.
    """
    request = plan.request
    prepared = plan.prepared
    task = session.get(Task, request.task_id)
    if task is None:
        raise TaskError(
            TaskErrorCode.TASK_NOT_FOUND,
            f"task {request.task_id} does not exist",
            {"task_id": request.task_id},
        )
    load_active_project(session, request.project_id)
    stage, state = INITIAL_STATUS
    jobs: list[dict[str, Any]] = [
        {
            "id": new_id(),
            "task_id": task.id,
            "sequence": plan.first_sequence + offset,
            "start_position": plan.first_position + job_range.start,
            "item_count": job_range.count,
            "stage": stage.value,
            "state": state.value,
            "assignee": None,
            "comments": [],
            "created_at": prepared.now,
            "updated_at": prepared.now,
        }
        for offset, job_range in enumerate(split_into_jobs(prepared.keys, plan.job_size))
    ]
    session.execute(insert(table_of(Job)), jobs)
    task.item_count = plan.first_position + len(prepared.rows)
    task.updated_at = prepared.now
    refresh_task_bytes(session, task.id)
    if request.target_task_id is not None:
        session.add(
            ItemGroup(
                id=request.activity_id,
                project_id=request.project_id,
                kind=APPEND_MARKER_KIND,
                name=None,
                parameters={"task_id": task.id, "jobs": len(jobs)},
                created_at=prepared.now,
                updated_at=prepared.now,
            )
        )
    bump_store_revision(session, request.project_id)
    session.flush()
    return task_with_jobs(session, task, plan.first_sequence)


def discard_import(session: Session, plan: ImportPlan) -> None:
    """Remove the partial rows of a plan whose apply failed; a completed import is left alone.

    Args:
        session: Write session (the single writer's).
        plan: The plan of ``begin_import``.
    """
    task = session.get(Task, plan.request.task_id)
    if task is not None and task.item_count == 0:
        session.delete(task)
        session.flush()
    elif task is not None and task.item_count > plan.first_position:
        return  # completed: the import is there
    elif task is not None:
        discard_beyond(session, task)
    group_ids = [group.id for group in plan.prepared.groups]
    for start in range(0, len(group_ids), DELETE_BATCH):
        session.execute(delete(ItemGroup).where(ItemGroup.id.in_(group_ids[start : start + DELETE_BATCH])))


def sweep_unfinished_imports(session: Session) -> int:
    """Remove every leftover of an unfinished import.

    That is: empty tasks, items past ``item_count``, unused videos and import groups without members. Run it
    at server start, before any activity runs (nothing is being applied then).

    Args:
        session: Write session.

    Returns:
        The number of tasks cleaned.
    """
    empty = session.scalars(select(Task).where(Task.item_count == 0)).all()
    for task in empty:
        session.delete(task)
    session.flush()
    beyond = exists().where(Item.task_id == Task.id, Item.position >= Task.item_count)
    trailing = session.scalars(select(Task).where(Task.item_count > 0, beyond)).all()
    for task in trailing:
        discard_beyond(session, task)
    discard_empty_groups(session)
    return len(empty) + len(trailing)
