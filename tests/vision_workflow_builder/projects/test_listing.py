"""Tests for vision_workflow_builder.projects.listing."""

from pathlib import Path

import pytest
from sqlalchemy.orm import Session
from tests.vision_workflow_builder.conftest import FakeClock
from tests.vision_workflow_builder.orchestration.test_fingerprints import IMPORT_NODE, canvas
from tests.vision_workflow_builder.storage.test_pipeline_tables import version
from tests.vision_workflow_builder.storage.test_run_tables import block_run, insert

from vision_workflow_builder.pipeline.project_words import PipelineWord
from vision_workflow_builder.projects.catalog import ClassCatalog
from vision_workflow_builder.projects.listing import ProjectListing, ProjectStateFilter
from vision_workflow_builder.projects.models import ClassSpec
from vision_workflow_builder.projects.service import ProjectService
from vision_workflow_builder.projects.trash import TrashPlaces, TrashService
from vision_workflow_builder.storage.blobs import BlobStore
from vision_workflow_builder.storage.pagination import InvalidCursorError, InvalidPageRequestError
from vision_workflow_builder.storage.project_tables import ProjectState, Task

LISTING = ProjectListing()


def names(page: object) -> list[str]:
    """Give the names of the rows of a page.

    Args:
        page: Page of project summaries.

    Returns:
        The names, in page order.
    """
    return [item.name for item in page.items]  # type: ignore[attr-defined]


def add_runs(session: Session, clock: FakeClock, project_id: str, *states: str) -> None:
    """Give a project a one-block canvas and one run of the block per state, newest last.

    Args:
        session: Write session.
        clock: Fake clock.
        project_id: Project.
        *states: Block run states, oldest first.
    """
    row = version(project_id, 1, clock)
    row.document = canvas(IMPORT_NODE)
    insert(session, row)
    for index, state in enumerate(states):
        insert(
            session,
            block_run(project_id, clock, id=f"{project_id}-{index}", block_id="imp", state=state),
        )


def test_search_matches_name_description_and_id_without_wildcards(session: Session, clock: FakeClock) -> None:
    """The text finds a substring of the name, description or id, ignoring case; % and _ are literal."""
    service = ProjectService(clock)
    cars = service.create(session, "Street Cars", "night shots")
    service.create(session, "Trees", "100% leaves")
    service.create(session, "Rock_fall")
    assert names(LISTING.list_summaries(session, text="cars")) == ["Street Cars"]
    assert names(LISTING.list_summaries(session, text="NIGHT")) == ["Street Cars"]
    assert names(LISTING.list_summaries(session, text=cars.id)) == ["Street Cars"]
    assert names(LISTING.list_summaries(session, text="%")) == ["Trees"]
    assert names(LISTING.list_summaries(session, text="k_f")) == ["Rock_fall"]
    assert len(LISTING.list_summaries(session, text="   ").items) == 3


def test_state_filters_lifecycle_and_hides_the_trash(
    session: Session, clock: FakeClock, tmp_path: Path
) -> None:
    """Active is the default, archived and all widen it, and a project in the trash never shows."""
    service = ProjectService(clock)
    ids = {name: service.create(session, name).id for name in ("a", "b", "c")}
    service.archive(session, ids["b"])
    trash = TrashService(TrashPlaces(tmp_path, tmp_path / "activities", BlobStore(tmp_path / "blobs")))
    trash.move_to_trash(session, ids["c"])
    assert names(LISTING.list_summaries(session)) == ["a"]
    archived = LISTING.list_summaries(session, state=ProjectStateFilter.ARCHIVED)
    assert names(archived) == ["b"] and archived.items[0].archived is True
    everything = LISTING.list_summaries(session, state=ProjectStateFilter.ALL, sort="name", descending=False)
    assert names(everything) == ["a", "b"] and everything.total == 2


def test_summaries_carry_counts_and_cached_bytes_from_grouped_queries(
    session: Session, clock: FakeClock
) -> None:
    """Tasks, items, active classes and cached run-file bytes are summed per project."""
    service = ProjectService(clock)
    full = service.create(session, "Full").id
    bare = service.create(session, "Bare").id
    ClassCatalog(clock).update_classes(session, full, [ClassSpec("car"), ClassSpec("tree")])
    ClassCatalog(clock).update_classes(session, full, [ClassSpec("car")])
    for index, count in enumerate((3, 4)):
        insert(
            session,
            Task(
                id=f"t{index}",
                project_id=full,
                name=f"t{index}",
                source_kind="folder",
                job_size=2,
                item_count=count,
                created_at=clock(),
                updated_at=clock(),
            ),
        )
    insert(
        session,
        block_run(full, clock, id="r1", bytes_input=1, bytes_output=20, bytes_tmp=300),
        block_run(full, clock, id="r2", bytes_output=4000),
    )
    rows = {item.id: item for item in LISTING.list_summaries(session).items}
    assert (rows[full].counts.tasks, rows[full].counts.items, rows[full].counts.classes) == (2, 7, 1)
    assert (rows[full].bytes, rows[full].labeled_share) == (4321, None)
    assert (rows[bare].counts.tasks, rows[bare].counts.items, rows[bare].bytes) == (0, 0, 0)
    assert rows[bare].pipeline_state is PipelineWord.EMPTY and rows[bare].running_blocks == 0


def test_pipeline_word_filter_lists_projects_in_that_state(session: Session, clock: FakeClock) -> None:
    """A pipeline word filter keeps the matching projects and the rows say the same word."""
    service = ProjectService(clock)
    failed, running, fresh, empty = (
        service.create(session, name).id for name in ("failed", "running", "fresh", "empty")
    )
    add_runs(session, clock, failed, "done", "failed")
    add_runs(session, clock, running, "queued")
    add_runs(session, clock, fresh)
    assert names(LISTING.list_summaries(session, state=ProjectStateFilter.FAILED)) == ["failed"]
    page = LISTING.list_summaries(session, state=ProjectStateFilter.RUNNING)
    assert names(page) == ["running"] and page.items[0].running_blocks == 1 and page.total == 1
    assert names(LISTING.list_summaries(session, state=ProjectStateFilter.NOT_RUN)) == ["fresh"]
    assert names(LISTING.list_summaries(session, state=ProjectStateFilter.EMPTY)) == ["empty"]
    assert LISTING.list_summaries(session, state=ProjectStateFilter.UP_TO_DATE).items == []
    assert empty and len(LISTING.list_summaries(session).items) == 4


def test_pipeline_word_filter_follows_include_archived_and_the_search(
    session: Session, clock: FakeClock
) -> None:
    """Archived projects join a pipeline word filter only on request; the search narrows it."""
    service = ProjectService(clock)
    kept, hidden = service.create(session, "kept").id, service.create(session, "hidden").id
    add_runs(session, clock, kept, "failed")
    add_runs(session, clock, hidden, "failed")
    service.archive(session, hidden)
    failed = ProjectStateFilter.FAILED
    assert names(LISTING.list_summaries(session, state=failed)) == ["kept"]
    assert len(LISTING.list_summaries(session, state=failed, include_archived=True).items) == 2
    assert names(LISTING.list_summaries(session, state=failed, include_archived=True, text="hid")) == [
        "hidden"
    ]


def test_cached_words_are_read_and_only_unknown_words_are_computed(
    session: Session, clock: FakeClock
) -> None:
    """A cached word wins over the blocks (it is not recomputed on read); an unknown one is computed."""
    service = ProjectService(clock)
    cached, unknown = service.create(session, "cached").id, service.create(session, "unknown").id
    session.add(ProjectState(project_id=cached, pipeline_word=PipelineWord.FAILED.value, running_blocks=2))
    session.add(ProjectState(project_id=unknown, pipeline_word=None, running_blocks=0))
    session.flush()
    rows = {item.name: item for item in LISTING.list_summaries(session).items}
    assert (rows["cached"].pipeline_state, rows["cached"].running_blocks) == (PipelineWord.FAILED, 2)
    assert rows["unknown"].pipeline_state is PipelineWord.EMPTY
    assert names(LISTING.list_summaries(session, state=ProjectStateFilter.FAILED)) == ["cached"]
    assert names(LISTING.list_summaries(session, state=ProjectStateFilter.EMPTY)) == ["unknown"]


@pytest.mark.parametrize("sort", ["name", "created_at", "updated_at"])
def test_paging_is_stable_under_inserts_and_deletes(session: Session, clock: FakeClock, sort: str) -> None:
    """Rows added or removed between two requests never repeat or skip a row of the next pages."""
    service = ProjectService(clock)
    ids = [service.create(session, f"p{index}").id for index in range(6)]
    first = LISTING.list_summaries(session, sort=sort, descending=False, limit=2)
    assert first.next_cursor is not None and first.total == 6
    seen = names(first)
    service.create(session, "p0-new")
    service.archive(session, ids[2])
    rest = LISTING.list_summaries(session, sort=sort, descending=False, limit=2, cursor=first.next_cursor)
    while True:
        seen += names(rest)
        if rest.next_cursor is None:
            break
        rest = LISTING.list_summaries(session, sort=sort, descending=False, limit=2, cursor=rest.next_cursor)
    assert len(seen) == len(set(seen)) and {"p0", "p1"} <= set(seen[:2])
    assert {"p3", "p4", "p5"} <= set(seen) and "p2" not in seen[2:]


def test_bad_sort_limit_and_cursor_are_refused(session: Session, clock: FakeClock) -> None:
    """The sort key and limit are whitelisted and a cursor cannot cross sort keys."""
    service = ProjectService(clock)
    for name in ("a", "b"):
        service.create(session, name)
    with pytest.raises(InvalidPageRequestError):
        LISTING.list_summaries(session, sort="id")
    with pytest.raises(InvalidPageRequestError):
        LISTING.list_summaries(session, limit=0)
    cursor = LISTING.list_summaries(session, sort="name", limit=1).next_cursor
    with pytest.raises(InvalidCursorError):
        LISTING.list_summaries(session, sort="created_at", limit=1, cursor=cursor)
