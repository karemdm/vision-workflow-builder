"""Share the synthetic video fixture of the media tests and the stored runs of the prediction tests."""

import json
from pathlib import Path
from types import SimpleNamespace
from typing import Any, cast

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session
from tests.vision_workflow_builder.media.conftest import make_video

from vision_workflow_builder.activities.kinds import WORKFLOW_RUN_KIND
from vision_workflow_builder.activities.runner import ActivityRunner
from vision_workflow_builder.projects.service import ProjectService
from vision_workflow_builder.storage.project_tables import Item
from vision_workflow_builder.tasks.models import ItemKind, ItemSpec, SourceKind
from vision_workflow_builder.tasks.prediction_results import RunResults, open_run
from vision_workflow_builder.tasks.service import TaskService
from vision_workflow_builder.workers.report_export import SUFFIXES
from vision_workflow_builder.workers.results_index import append_entry, entry_from_files

__all__ = ["FakeRunner", "make_video", "opened", "region", "run", "run_folder", "task_item_ids", "write_run"]

RUN_ID = "run1"


class FakeRunner:
    """The part of the activity runner the results code uses: ``get``."""

    def __init__(self, kind: str = WORKFLOW_RUN_KIND) -> None:
        """Create the runner.

        Args:
            kind: Kind of every activity it returns.
        """
        self.kind = kind

    def get(self, activity_id: str) -> Any:
        """Return an activity with this id and the runner's kind.

        Args:
            activity_id: Activity id.

        Returns:
            An object with ``id`` and ``kind``.
        """
        return SimpleNamespace(id=activity_id, kind=self.kind)


def region(class_id: str, **changes: Any) -> dict[str, Any]:
    """Build one report region.

    Args:
        class_id: Class id (its name is the id in capitals).
        **changes: Fields that replace the defaults.

    Returns:
        The region as the report file stores it.
    """
    base: dict[str, Any] = {
        "region_id": f"r-{class_id}",
        "source": "detections",
        "class_id": class_id,
        "class_name": class_id.upper(),
        "score": 0.9,
        "box": [1, 2, 3, 4],
        "labels": [],
    }
    return base | changes


def run_folder(activities_dir: Path, activity_id: str = RUN_ID) -> Path:
    """Return the results folder of a run.

    Args:
        activities_dir: Parent folder of the activity folders.
        activity_id: Activity id.

    Returns:
        ``<activities_dir>/<activity_id>/results``.
    """
    return activities_dir / activity_id / "results"


def write_run(
    activities_dir: Path,
    item_ids: list[str],
    finished: dict[str, list[dict[str, Any]] | None],
    activity_id: str = RUN_ID,
) -> None:
    """Write the folder of a run the way the worker leaves it.

    Args:
        activities_dir: Parent folder of the activity folders.
        item_ids: Items of the run, in order.
        finished: Items that have a result: their regions for a done item, ``None`` for a failed one.
        activity_id: Activity id.
    """
    folder = run_folder(activities_dir, activity_id)
    folder.mkdir(parents=True, exist_ok=True)
    items = [{"item_id": item_id, "content_hash": "h", "path": "p"} for item_id in item_ids]
    (folder.parent / "input.json").write_text(json.dumps({"items": items}), encoding="utf-8")
    for item_id, regions in finished.items():
        failed = regions is None
        document = {
            "item_id": item_id,
            "status": "failed" if failed else "done",
            "seconds": 0.5,
            "outputs": {"out": {"report": {"rows": []}}},
            "files": {} if failed else {kind: item_id + suffix for kind, suffix in SUFFIXES.items()},
            "trace": [{"node": "in", "block": "input@1", "status": "source", "seconds": 0.1}],
            "error": {"code": "unreadable_image", "message": "x"} if failed else None,
        }
        (folder / f"{item_id}.json").write_text(json.dumps(document), encoding="utf-8")
        if not failed:
            report = {"regions": regions, "skipped_inputs": [], "skipped_nodes": []}
            (folder / (item_id + SUFFIXES["json"])).write_text(json.dumps(report), encoding="utf-8")
            (folder / (item_id + SUFFIXES["csv"])).write_text("csv", encoding="utf-8")
            (folder / (item_id + SUFFIXES["overlay"])).write_bytes(b"png")
        append_entry(folder, entry_from_files(folder, document))


@pytest.fixture
def task_item_ids(session: Session) -> list[str]:
    """Create a project with a task of six images and give the item ids in position order.

    Args:
        session: Session on a migrated database.

    Returns:
        The ids; the names are ``img0.png`` to ``img5.png``.
    """
    project = ProjectService().create(session, "P").id
    specs = [ItemSpec(ItemKind.IMAGE, "c" * 64, 10, f"img{index}.png") for index in range(6)]
    task = TaskService().create_task(session, project, "T", SourceKind.FOLDER, specs).task
    return list(session.scalars(select(Item.id).where(Item.task_id == task.id).order_by(Item.position)))


def opened(activities_dir: Path, kind: str = WORKFLOW_RUN_KIND) -> RunResults:
    """Open the run the tests write.

    Args:
        activities_dir: Parent folder of the activity folders.
        kind: Kind the fake runner gives the activity.

    Returns:
        The opened run.
    """
    return open_run(cast(ActivityRunner, FakeRunner(kind)), activities_dir, RUN_ID)


@pytest.fixture
def run(task_item_ids: list[str], tmp_path: Path) -> RunResults:
    """Write a run of six items: two with regions, one empty, one failed, two not run yet.

    Args:
        task_item_ids: Item ids of the task.
        tmp_path: Temporary folder.

    Returns:
        The opened run.
    """
    ids = task_item_ids
    finished = {
        ids[0]: [region("car"), region("car"), region("bus")],
        ids[1]: [],
        ids[2]: None,
        ids[3]: [region("bus")],
    }
    write_run(tmp_path, ids, finished)
    return opened(tmp_path)
