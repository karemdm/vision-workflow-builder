"""Worker ``data.import``: scan a folder of images or sample a video and describe what to store.

The worker never opens the database and does not write the blob store (both belong to the server,
see docs/design/03-architecture.md). It reads the source, computes SHA-256 and perceptual hashes,
saves video frames under ``<activity folder>/staging`` and writes ``import_manifest.json``. The images of a
folder are hashed on a few threads (``media/parallel.py``) and taken back in folder order. Its
``result`` message is small (counts and a sample of skipped files); the server reads the manifest,
copies the files into the blob store and commits the task in chunks (``tasks/import_apply.py``).

Parameters (``spec.json`` -> ``params``): ``path`` (a folder of images or one video file), ``name``,
``job_size``, ``recursive`` (folders), ``target_fps`` (default 1.0), ``every_nth`` (replaces the fps
rule), ``max_frames``, ``frame_format`` (``jpg`` or ``png``) and ``near_duplicate_distance``
(maximum Hamming distance of two perceptual hashes that count as near-duplicates, default 4).

Resume level: ``no``. An interrupted import starts again from the first file; nothing was committed.
"""

import json
import os
import shutil
import sys
import time
from collections.abc import Sequence
from contextlib import closing
from pathlib import Path
from typing import Any, TextIO

from vision_workflow_builder.media.errors import MediaError
from vision_workflow_builder.media.formats import MediaKind, classify_path
from vision_workflow_builder.media.frames import FrameFormat, SamplingPolicy, iter_frames, save_frame
from vision_workflow_builder.media.parallel import ordered_map
from vision_workflow_builder.media.probe import probe_video
from vision_workflow_builder.media.similarity import dhash, group_near_duplicates
from vision_workflow_builder.workers.emit import (
    Emitter,
    Heartbeat,
    activity_dir_from_argv,
    cancel_requested,
    read_spec,
)
from vision_workflow_builder.workers.import_scan import (
    ImportBatch,
    hash_image,
    item_entry,
    list_folder,
    sha256_file,
)

MANIFEST_NAME = "import_manifest.json"
MANIFEST_VERSION = 1
STAGING_NAME = "staging"
DEFAULT_TARGET_FPS = 1.0
DEFAULT_NEAR_DUPLICATE_DISTANCE = 4
DEFAULT_JOB_SIZE = 50
SKIPPED_SAMPLE = 20
HEARTBEAT_SECONDS = 1.0
PROGRESS_SECONDS = 0.25
"""Least time between two progress lines of a folder scan (the runner keeps at most two per second)."""


class ImportFailedError(Exception):
    """The import cannot produce a task; the message is reported as the activity error."""

    def __init__(self, code: str, message: str) -> None:
        """Create the error.

        Args:
            code: Stable code, for example ``no_items``.
            message: Plain-language explanation.
        """
        super().__init__(message)
        self.code = code


def scan_file(path: Path) -> tuple[int, str, int] | OSError:
    """Hash one image (runs on a thread of the scan pool).

    Args:
        path: Image file.

    Returns:
        Its perceptual hash, SHA-256 and size, or the error that makes it unreadable.
    """
    try:
        perceptual = hash_image(path)
        digest, size = sha256_file(path)
    except OSError as error:
        return error
    return perceptual, digest, size


def import_images(folder: Path, params: dict[str, Any], emitter: Emitter, activity_dir: Path) -> ImportBatch:
    """Scan a folder: hash every readable image and skip the corrupt ones.

    The files are hashed on a few threads and taken back in folder order; progress is sent at most every
    ``PROGRESS_SECONDS`` and after the last file.

    Args:
        folder: Folder of images.
        params: Worker parameters.
        emitter: Progress output.
        activity_dir: Activity folder, polled for the cancel file.

    Returns:
        The collected items; ``items`` stops early when a cancel was requested.
    """
    batch = ImportBatch()
    files = list_folder(folder, bool(params.get("recursive", True)), batch)
    last_report = 0.0
    scanned = ordered_map(scan_file, files, should_stop=lambda: cancel_requested(activity_dir))
    with closing(scanned) as results:
        for position, (path, outcome) in enumerate(zip(files, results, strict=False)):
            if isinstance(outcome, OSError):
                batch.skip(path, "corrupt", str(outcome)[:200])
            else:
                perceptual, digest, size = outcome
                batch.items.append(
                    item_entry(
                        path,
                        digest,
                        size,
                        path.relative_to(folder).as_posix(),
                        staged=False,
                        source_path=str(path),
                    )
                )
                batch.hashes.append(perceptual)
            now = time.monotonic()
            if now - last_report >= PROGRESS_SECONDS or position + 1 == len(files):
                last_report = now
                emitter.progress((position + 1) / len(files), f"Image {position + 1} of {len(files)}")
    return batch


def import_video(video: Path, params: dict[str, Any], emitter: Emitter, activity_dir: Path) -> ImportBatch:
    """Sample the frames of a video and stage them as image files.

    A decoding error after some frames keeps those frames and reports the video as partly skipped.

    Args:
        video: Video file.
        params: Worker parameters.
        emitter: Progress output.
        activity_dir: Activity folder: cancel file and staging area.

    Returns:
        The collected frames; ``items`` stops early when a cancel was requested.

    Raises:
        ImportFailedError: When the video cannot be opened or yields no frame.
    """
    batch = ImportBatch()
    frame_format = FrameFormat(params.get("frame_format", FrameFormat.JPEG.value))
    every_nth = params.get("every_nth")
    max_frames = params.get("max_frames")
    try:
        info = probe_video(video)
        digest, size = sha256_file(video)
        policy = SamplingPolicy(
            every_nth=int(every_nth or 1),
            target_fps=None if every_nth else float(params.get("target_fps", DEFAULT_TARGET_FPS)),
            max_frames=None if max_frames is None else int(max_frames),
        )
        staging = activity_dir / STAGING_NAME
        for index, timestamp, image in iter_frames(video, policy, lambda: cancel_requested(activity_dir)):
            target = save_frame(image, staging, index, frame_format)
            frame_digest, frame_size = sha256_file(target)
            batch.items.append(
                item_entry(
                    target,
                    frame_digest,
                    frame_size,
                    f"{video.stem}_frame_{index:08d}.{frame_format.value}",
                    staged=True,
                    frame_index=index,
                    timestamp_seconds=round(timestamp, 6),
                )
            )
            batch.hashes.append(dhash(image))
            if info.duration_s > 0:
                emitter.progress(timestamp / info.duration_s, f"Frame {len(batch.items)}")
    except MediaError as error:
        if not batch.items:
            raise ImportFailedError(error.code.value, str(error)) from error
        batch.skip(video, "decode_error", f"stopped after {len(batch.items)} frames: {error}"[:200])
        emitter.warning(f"{video.name} could not be decoded to the end; kept {len(batch.items)} frames")
    except OSError as error:
        raise ImportFailedError("unreadable", f"Cannot read {video.name}: {error}") from error
    batch.video = {
        "path": str(video),
        "sha256": digest,
        "size_bytes": size,
        "source_name": video.name[-500:],
        "duration_seconds": info.duration_s or None,
    }
    return batch


def write_manifest(
    activity_dir: Path, source_kind: str, params: dict[str, Any], batch: ImportBatch, distance: int
) -> dict[str, Any]:
    """Write the manifest atomically and build the small result message.

    Args:
        activity_dir: Activity folder.
        source_kind: ``folder`` or ``video``.
        params: Worker parameters (name and job size are echoed for the server).
        batch: Collected items.
        distance: Near-duplicate threshold used for the groups.

    Returns:
        The payload of the ``result`` message.
    """
    groups = [group for group in group_near_duplicates(batch.hashes, distance) if len(group) > 1]
    manifest = {
        "version": MANIFEST_VERSION,
        "source_kind": source_kind,
        "name": params.get("name") or Path(str(params["path"])).stem or "Import",
        "job_size": int(params.get("job_size", DEFAULT_JOB_SIZE)),
        "near_duplicate_distance": distance,
        "video": batch.video,
        "items": batch.items,
        "groups": groups,
        "skipped": batch.skipped,
    }
    temporary = activity_dir / f"{MANIFEST_NAME}.tmp"
    temporary.write_text(json.dumps(manifest), encoding="utf-8")
    os.replace(temporary, activity_dir / MANIFEST_NAME)
    return {
        "manifest": MANIFEST_NAME,
        "source_kind": source_kind,
        "items": len(batch.items),
        "near_duplicate_groups": len(groups),
        "skipped": len(batch.skipped),
        "skipped_sample": batch.skipped[:SKIPPED_SAMPLE],
    }


def run(activity_dir: Path, stream: TextIO | None = None) -> int:
    """Run the import described by ``spec.json``.

    Args:
        activity_dir: Activity folder holding ``spec.json``.
        stream: Output stream; defaults to standard output.

    Returns:
        The exit code: 0 when done or cancelled, 1 after a reported error.
    """
    spec = read_spec(activity_dir)
    params: dict[str, Any] = spec.get("params") or {}
    emitter = Emitter(spec["activity"], stream)
    emitter.hello(worker="data.import")
    shutil.rmtree(activity_dir / STAGING_NAME, ignore_errors=True)
    with Heartbeat(emitter, interval=HEARTBEAT_SECONDS):
        try:
            source = Path(str(params.get("path", "")))
            if source.is_dir():
                source_kind, batch = "folder", import_images(source, params, emitter, activity_dir)
            elif source.is_file() and classify_path(source) is MediaKind.VIDEO:
                source_kind, batch = "video", import_video(source, params, emitter, activity_dir)
            else:
                raise ImportFailedError(
                    "bad_source", f"{source.name or 'the path'} is not a folder or a video"
                )
            if cancel_requested(activity_dir):
                shutil.rmtree(activity_dir / STAGING_NAME, ignore_errors=True)
                emitter.log("Cancelled; no task was created")
                return 0
            if not batch.items:
                raise ImportFailedError("no_items", "No readable image or frame was found")
            distance = int(params.get("near_duplicate_distance", DEFAULT_NEAR_DUPLICATE_DISTANCE))
            result = write_manifest(activity_dir, source_kind, params, batch, distance)
        except (ImportFailedError, ValueError, OSError) as error:
            shutil.rmtree(activity_dir / STAGING_NAME, ignore_errors=True)
            emitter.error(str(error), code=getattr(error, "code", "invalid_parameters"))
            return 1
        emitter.progress(1.0, f"{result['items']} items ready")
        emitter.result(result)
        emitter.done()
    return 0


def main(argv: Sequence[str] | None = None) -> int:
    """Run the worker from the command line.

    Args:
        argv: Command-line arguments; the last one is the activity folder.

    Returns:
        The exit code.
    """
    return run(activity_dir_from_argv(argv))


if __name__ == "__main__":
    sys.exit(main())
