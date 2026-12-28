"""Submit a data import: validate what the user asked for and queue the ``data.import`` activity.

The function here is what the import endpoint (and the ``vwb import`` command) calls. It checks the
request and starts the worker; creating the task happens later, when the worker finishes (see
``tasks/import_apply.py``).

The source path is checked as text before the file system is touched: paths that start with two
separators (network UNC, extended and device paths), drive-relative paths (``C:folder``) and Windows
reserved device names (``CON``, ``NUL``, ``COM1``...) in any component are refused on every operating
system, and so are ``..`` segments. The allowed roots, when configured, are compared with that lexical
absolute path first. Symlinks inside an imported folder are followed: the server is a local,
single-user tool and the user chose the folder.
"""

import math
import os
import re
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from vision_workflow_builder.activities.kinds import DATA_IMPORT_KIND
from vision_workflow_builder.activities.models import Activity, ActivityPriority
from vision_workflow_builder.activities.runner import ActivityRunner
from vision_workflow_builder.core.errors import AppError
from vision_workflow_builder.core.paths import SEPARATORS
from vision_workflow_builder.media.formats import MediaKind, classify_path
from vision_workflow_builder.projects.validation import clean_name
from vision_workflow_builder.tasks.errors import TaskError, TaskErrorCode
from vision_workflow_builder.tasks.models import JOB_SIZE, MAX_JOB_SIZE

MAX_TARGET_FPS = 1000.0
MAX_NEAR_DUPLICATE_DISTANCE = 64
DEFAULT_NEAR_DUPLICATE_DISTANCE = 4
FRAME_FORMATS = ("jpg", "png")
PREDICT_ONLY_PARAM = "predict_only"
"""Activity parameter that marks the imported items for prediction only (decision 31)."""
NETWORK_PREFIXES = ("\\\\", "//", "\\/", "/\\")  # two separators: UNC, extended and device paths
DRIVE_RELATIVE = re.compile(r"^[A-Za-z]:(?![\\/])")
RESERVED_DEVICE_NAMES = frozenset(
    {
        "CON",
        "PRN",
        "AUX",
        "NUL",
        *(f"COM{number}" for number in range(1, 10)),
        *(f"LPT{number}" for number in range(1, 10)),
    }
)


@dataclass(frozen=True)
class ImportSpec:
    """What to import.

    Attributes:
        path: Absolute path of a folder of images or of one video file.
        name: Name of the new task; defaults to the folder or file name.
        job_size: Items per annotation job.
        recursive: Whether a folder is scanned including its sub-folders.
        target_fps: Frames per second of video time to keep (video only).
        every_nth: Keep every N-th frame instead of using ``target_fps`` (video only).
        max_frames: Stop after this many frames (video only).
        frame_format: ``jpg`` or ``png`` for extracted frames (video only).
        near_duplicate_distance: Largest Hamming distance between perceptual hashes that groups two
            items as near-duplicates; they then stay together when the data is split.
        predict_only: Mark the items for prediction only: they stay out of the measure set and out of
            Annotate's queue (decision 31).
    """

    path: str
    name: str | None = None
    job_size: int = JOB_SIZE
    recursive: bool = True
    target_fps: float = 1.0
    every_nth: int | None = None
    max_frames: int | None = None
    frame_format: str = "jpg"
    near_duplicate_distance: int = DEFAULT_NEAR_DUPLICATE_DISTANCE
    predict_only: bool = False


def invalid(detail: str, field: str) -> TaskError:
    """Build a validation error.

    Args:
        detail: What is wrong.
        field: Offending field.

    Returns:
        The error, ready to raise.
    """
    return TaskError(TaskErrorCode.VALIDATION, detail, {"field": field})


def unsafe_path() -> AppError:
    """Build the error of a source path that is refused.

    Returns:
        A ``path_unsafe`` error for the ``path`` field.
    """
    return AppError("path_unsafe", {"field": "path"}, "the path is not allowed")


def is_reserved_name(component: str) -> bool:
    """Tell whether a path component is a Windows reserved device name, with or without extension.

    Args:
        component: One path component.

    Returns:
        ``True`` for ``CON``, ``nul.txt``, ``COM1 .log`` and the like.
    """
    return component.split(".", 1)[0].rstrip(" ").upper() in RESERVED_DEVICE_NAMES


def check_lexically(raw: str) -> None:
    """Refuse unsafe path text before the file system is touched.

    Args:
        raw: Path typed by the user.

    Raises:
        AppError: With ``path_unsafe`` for empty paths, null bytes, ``..`` segments, UNC, extended and
            device paths, drive-relative paths and reserved device names.
    """
    components = SEPARATORS.split(raw)
    if (
        not raw.strip()
        or "\x00" in raw
        or ".." in components
        or raw.startswith(NETWORK_PREFIXES)
        or DRIVE_RELATIVE.match(raw)
        or any(is_reserved_name(component) for component in components)
    ):
        raise unsafe_path()


def check_inside_roots(path: Path, allowed_roots: Sequence[Path], *, resolved: bool = False) -> None:
    """Refuse a path outside the allowed roots (shared by data and model imports).

    Call it twice: on the typed path (``resolved=False``, a plain prefix check) and on the path after
    ``Path.resolve`` (``resolved=True``, which also catches a symlink that leads outside).

    Args:
        path: Absolute path to check.
        allowed_roots: Folders the path must be inside; empty allows any.
        resolved: Whether ``path`` was resolved, so the roots are resolved too before comparing.

    Raises:
        AppError: With ``path_unsafe`` when the path is outside every root.
    """
    if not allowed_roots:
        return
    roots = [Path(os.path.abspath(root)) for root in allowed_roots]
    if resolved:
        roots = [root.resolve() for root in roots]
    if not any(path.is_relative_to(root) for root in roots):
        raise unsafe_path()


def resolve_source(raw: str, allowed_roots: Sequence[Path]) -> Path:
    """Check the source path and resolve it.

    Args:
        raw: Path typed by the user.
        allowed_roots: Folders the source must be inside; empty allows any folder (the design
            defines no import roots: the server is local and single-user).

    Returns:
        The resolved path of an existing folder or supported video file.

    Raises:
        AppError: With ``path_unsafe`` for text that ``check_lexically`` refuses or a path outside the roots.
        TaskError: With ``VALIDATION`` when it is relative, missing, or neither folder nor video.
    """
    check_lexically(raw)
    path = Path(raw)
    if not path.is_absolute():
        raise invalid("the path must be absolute", "path")
    check_inside_roots(path, allowed_roots)
    if not path.exists():
        raise invalid("the path does not exist", "path")
    resolved = path.resolve()
    check_inside_roots(resolved, allowed_roots, resolved=True)  # a symlink may lead outside
    if not resolved.is_dir() and classify_path(resolved) is not MediaKind.VIDEO:
        raise invalid("the path must be a folder of images or a video file", "path")
    return resolved


def import_params(spec: ImportSpec, allowed_roots: Sequence[Path] = ()) -> dict[str, Any]:
    """Validate an import request and build the parameters of the worker.

    Args:
        spec: The request.
        allowed_roots: Folders the source must be inside; empty allows any.

    Returns:
        The ``params`` of the activity, with the resolved path.

    Raises:
        AppError: With ``path_unsafe`` when the path is unsafe.
        TaskError: With ``VALIDATION`` when a value is not valid.
        ProjectError: With ``VALIDATION`` when the name is invalid.
    """
    source = resolve_source(spec.path, allowed_roots)
    if not 1 <= spec.job_size <= MAX_JOB_SIZE:
        raise invalid(f"job_size must be between 1 and {MAX_JOB_SIZE}", "job_size")
    if not (math.isfinite(spec.target_fps) and 0 < spec.target_fps <= MAX_TARGET_FPS):
        raise invalid(f"target_fps must be above 0 and at most {MAX_TARGET_FPS:g}", "target_fps")
    if spec.every_nth is not None and spec.every_nth < 1:
        raise invalid("every_nth must be at least 1", "every_nth")
    if spec.max_frames is not None and spec.max_frames < 1:
        raise invalid("max_frames must be at least 1", "max_frames")
    if spec.frame_format not in FRAME_FORMATS:
        raise invalid(f"frame_format must be one of {', '.join(FRAME_FORMATS)}", "frame_format")
    if not 0 <= spec.near_duplicate_distance <= MAX_NEAR_DUPLICATE_DISTANCE:
        raise invalid(
            f"near_duplicate_distance must be between 0 and {MAX_NEAR_DUPLICATE_DISTANCE}",
            "near_duplicate_distance",
        )
    name = clean_name(spec.name if spec.name is not None else (source.stem or source.name), "task")
    return {
        "path": str(source),
        "name": name,
        "job_size": spec.job_size,
        "recursive": spec.recursive,
        "target_fps": spec.target_fps,
        "every_nth": spec.every_nth,
        "max_frames": spec.max_frames,
        "frame_format": spec.frame_format,
        "near_duplicate_distance": spec.near_duplicate_distance,
        PREDICT_ONLY_PARAM: spec.predict_only,
    }


def submit_import(
    runner: ActivityRunner,
    project_id: str,
    spec: ImportSpec,
    allowed_roots: Sequence[Path] = (),
) -> Activity:
    """Validate an import request and queue the activity that reads the source.

    Args:
        runner: Activity runner of the server.
        project_id: Project that will own the task.
        spec: The request.
        allowed_roots: Folders the source must be inside; empty allows any.

    Returns:
        The waiting ``data.import`` activity. When it is done, pass its result to
        ``finish_import`` to create the task.

    Raises:
        AppError: With ``path_unsafe`` when the path is unsafe.
        TaskError: With ``VALIDATION`` when a value is not valid.
        ProjectError: With ``VALIDATION`` when the name is invalid.
    """
    params = import_params(spec, allowed_roots)
    return runner.submit(DATA_IMPORT_KIND, params, project_id=project_id, priority=ActivityPriority.NORMAL)
