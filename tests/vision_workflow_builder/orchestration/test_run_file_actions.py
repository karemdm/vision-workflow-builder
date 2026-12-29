"""Tests for vision_workflow_builder.orchestration.run_file_actions."""

from pathlib import Path
from typing import Any

import pytest
from sqlalchemy.orm import Session
from tests.vision_workflow_builder.conftest import FakeClock
from tests.vision_workflow_builder.orchestration.test_fingerprints import (
    IMPORT_NODE,
    LINK,
    PREDICT_NODE,
    PROJECT,
    add_canvas,
    add_model,
    canvas,
)
from tests.vision_workflow_builder.orchestration.test_run_files import write
from tests.vision_workflow_builder.orchestration.test_state import sealed
from tests.vision_workflow_builder.storage.test_project_tables import add_project
from tests.vision_workflow_builder.storage.test_run_tables import block_run, insert

from vision_workflow_builder.core.errors import AppError
from vision_workflow_builder.orchestration import run_file_actions
from vision_workflow_builder.orchestration.run_file_actions import (
    clear_tmp,
    delete_input,
    delete_output,
    list_dependents,
    project_storage,
)
from vision_workflow_builder.orchestration.run_files import (
    ArtifactLocation,
    ArtifactRole,
    record_artifact,
    refresh_sizes,
    run_folder,
    write_run_input,
)
from vision_workflow_builder.orchestration.state import pipeline_state
from vision_workflow_builder.projects.errors import ProjectError
from vision_workflow_builder.storage.project_tables import Project
from vision_workflow_builder.storage.run_tables import BlockRun, BlockRunInput
from vision_workflow_builder.tasks.models import ItemKind, ItemSpec, SourceKind
from vision_workflow_builder.tasks.service import TaskService

POST_NODE = dict(PREDICT_NODE, id="post")
READ = {"id": "e2", "source": {"node": "pre", "port": "items"}, "target": {"node": "post", "port": "items"}}


def add_runs(session: Session, clock: FakeClock, workspace: Path, project_id: str, **post: Any) -> None:
    """Insert done runs ``b1`` (Import), ``b2`` (Predict) and ``b3`` (Predict reading ``b2``) with files.

    ``b2`` has an input file, 7 bytes of temporary files and a results folder of 5 bytes in activity
    ``a2``; ``b3`` has an input file.

    Args:
        session: Write session.
        clock: Fake clock.
        workspace: Workspace folder.
        project_id: Project that owns the runs.
        **post: Columns of ``b3`` to override.
    """
    insert(
        session,
        block_run(project_id, clock, id="b1", block_id="imp", state="done"),
        block_run(project_id, clock, id="b2", block_id="pre", block_type="predict", state="done"),
        block_run(
            project_id,
            clock,
            **{"id": "b3", "block_id": "post", "block_type": "predict", "state": "done"} | post,
        ),
    )
    insert(session, BlockRunInput(block_run_id="b3", port="items", upstream_block_run_id="b2"))
    for run_id in ("b2", "b3"):
        row = session.get(BlockRun, run_id)
        assert row is not None
        write_run_input(session, workspace, row, {"run": run_id})
    row = session.get(BlockRun, "b2")
    assert row is not None
    write(run_folder(workspace, project_id, "pre", "b2").role_dir(ArtifactRole.TMP) / "scratch.bin", 7)
    results = write(workspace / "activities" / "a2" / "results" / "r.json", 5).parent
    record_artifact(session, workspace, "b2", ArtifactRole.OUTPUT, ArtifactLocation.ACTIVITY, results)
    refresh_sizes(session, workspace, row)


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
def seeded(session: Session, clock: FakeClock, workspace: Path) -> Path:
    """Insert project ``p-P`` with the runs of ``add_runs``.

    Args:
        session: Session.
        clock: Fake clock.
        workspace: Workspace folder.

    Returns:
        The workspace folder.
    """
    add_project(session, clock)
    add_runs(session, clock, workspace, PROJECT)
    return workspace


def test_delete_output_removes_the_results_and_stales_the_reader(
    session: Session, clock: FakeClock, seeded: Path
) -> None:
    """Deleting Predict output empties its results, ends in output_removed and stales the reader."""
    add_model(session)
    add_canvas(session, clock, 1, canvas(IMPORT_NODE, PREDICT_NODE, POST_NODE, edges=(LINK, READ)))
    project = session.get(Project, PROJECT)
    assert project is not None
    for run_id, node_data, inputs in (
        ("b2", PREDICT_NODE, {"items": []}),
        ("b3", POST_NODE, {"items": ["b2"]}),
    ):
        row = session.get(BlockRun, run_id)
        assert row is not None
        for column, value in sealed(session, project, node_data, inputs).items():
            setattr(row, column, value)
    assert pipeline_state(session, PROJECT).blocks["post"].state == "up_to_date"
    row = delete_output(session, seeded, PROJECT, "b2")
    assert (row.state, row.bytes_output, row.bytes_tmp) == ("output_removed", 0, 7)
    assert not (seeded / "activities" / "a2" / "results").exists()
    blocks = pipeline_state(session, PROJECT).blocks
    assert (blocks["pre"].state, blocks["post"].state) == ("output_removed", "stale")
    assert blocks["post"].stale_reasons == ["upstream_ran"]


def test_clear_tmp_and_delete_input_keep_the_other_files(session: Session, seeded: Path) -> None:
    """Each removal empties one role, updates its size and leaves the others."""
    row = clear_tmp(session, seeded, PROJECT, "b2")
    assert (row.bytes_tmp, row.bytes_output, row.state) == (0, 5, "done")
    row = delete_input(session, seeded, PROJECT, "b2")
    assert (row.bytes_input, row.bytes_output) == (0, 5)
    assert not run_folder(seeded, PROJECT, "pre", "b2").input_file.exists()
    assert (seeded / "activities" / "a2" / "results" / "r.json").is_file()


def test_delete_output_of_a_finished_run_that_did_not_succeed_keeps_its_state(
    session: Session, clock: FakeClock, workspace: Path
) -> None:
    """A failed run's partial results are deleted without changing its state."""
    add_project(session, clock)
    add_runs(session, clock, workspace, PROJECT)
    session.get(BlockRun, "b2").state = "failed"  # type: ignore[union-attr]
    assert delete_output(session, workspace, PROJECT, "b2").state == "failed"


@pytest.mark.parametrize(
    ("changes", "active_id"),
    [({"id": "b2", "state": "queued"}, "b2"), ({"id": "b3", "state": "running"}, "b3")],
    ids=["the run itself", "a dependent"],
)
def test_removal_is_refused_while_the_run_or_a_dependent_is_active(
    session: Session, seeded: Path, changes: dict[str, str], active_id: str
) -> None:
    """An unfinished run or reader refuses every removal and nothing is deleted."""
    row = session.get(BlockRun, changes["id"])
    assert row is not None
    row.state = changes["state"]
    for removal in (clear_tmp, delete_input, delete_output):
        with pytest.raises(AppError) as caught:
            removal(session, seeded, PROJECT, "b2")
        assert (caught.value.code, caught.value.params["block_run_id"]) == ("block_run_active", active_id)
    assert (seeded / "activities" / "a2" / "results" / "r.json").is_file()


@pytest.mark.parametrize(
    ("run_id", "code"),
    [("b1", "run_output_not_deletable"), ("x1", "validation_error")],
    ids=["import", "action"],
)
def test_outputs_that_are_not_run_files_are_refused(
    session: Session, clock: FakeClock, seeded: Path, run_id: str, code: str
) -> None:
    """Import output is the project's data, and an action row has no files."""
    insert(
        session,
        block_run(
            PROJECT,
            clock,
            id="x1",
            kind="action",
            block_id=None,
            block_type="predict",
            action="export",
            state="done",
        ),
    )
    with pytest.raises(AppError) as caught:
        delete_output(session, seeded, PROJECT, run_id)
    assert caught.value.code == code


def test_missing_and_archived_targets_are_refused(session: Session, seeded: Path) -> None:
    """An unknown run is not found; an archived project refuses removal."""
    with pytest.raises(AppError, match="does not exist"):
        clear_tmp(session, seeded, PROJECT, "nope")
    project = session.get(Project, PROJECT)
    assert project is not None
    project.archived_at = project.created_at
    with pytest.raises(ProjectError):
        clear_tmp(session, seeded, PROJECT, "b2")


def test_a_file_held_open_becomes_run_files_busy(
    session: Session, seeded: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """An OSError from the file work is reported as ``run_files_busy``."""

    def fail(*_: object) -> int:
        raise OSError("held open")

    monkeypatch.setattr(run_file_actions, "remove_role_files", fail)
    with pytest.raises(AppError) as caught:
        clear_tmp(session, seeded, PROJECT, "b2")
    assert (caught.value.code, caught.value.params) == ("run_files_busy", {"block_run_id": "b2"})


def test_dependents_are_listed_once_each(session: Session, seeded: Path) -> None:
    """Readers of a run are listed, once even through two ports; a run nobody reads has none."""
    insert(session, BlockRunInput(block_run_id="b3", port="other", upstream_block_run_id="b2"))
    found = list_dependents(session, PROJECT, "b2")
    assert [(item.block_run_id, item.block_id, item.kind) for item in found] == [("b3", "post", "block")]
    assert list_dependents(session, PROJECT, "b3") == []


def test_storage_totals_add_the_runs_and_count_each_blob_once_per_task(
    session: Session, seeded: Path
) -> None:
    """Run sizes are summed; items with the same blob count once per task (the cached task bytes)."""
    assert project_storage(session, PROJECT).bytes_items == 0
    specs = [ItemSpec(ItemKind.IMAGE, "d" * 64, 10, f"i{index}.png") for index in range(2)]
    specs.append(ItemSpec(ItemKind.IMAGE, "e" * 64, 4, "j.png"))
    TaskService().create_task(session, PROJECT, "batch", SourceKind.FOLDER, specs)
    totals = project_storage(session, PROJECT)
    assert (totals.bytes_input, totals.bytes_output, totals.bytes_tmp, totals.bytes_items) == (
        2 * len(b'{"run":"b2"}'),
        5,
        7,
        14,
    )
    TaskService().create_task(session, PROJECT, "again", SourceKind.FOLDER, specs[:1])
    assert project_storage(session, PROJECT).bytes_items == 24
