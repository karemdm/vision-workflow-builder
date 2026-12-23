"""Tests for vision_workflow_builder.activities.store."""

import threading
from datetime import timedelta

import pytest

from vision_workflow_builder.activities.errors import ActivityError, ActivityErrorCode
from vision_workflow_builder.activities.models import Activity, ActivityPriority, ActivityStatus, utc_now
from vision_workflow_builder.activities.store import ActivityStore, InMemoryActivityStore

BASE_TIME = utc_now()


def make_activity(activity_id: str, queue: str = "cpu", offset: int = 0) -> Activity:
    """Build a waiting activity.

    Args:
        activity_id: Identifier.
        queue: Queue name.
        offset: Seconds added to the creation time.

    Returns:
        The activity.
    """
    created = BASE_TIME + timedelta(seconds=offset)
    return Activity(
        activity_id,
        "train",
        None,
        queue,
        ActivityPriority.NORMAL,
        0,
        ActivityStatus.WAITING,
        created,
        created,
    )


def test_in_memory_store_satisfies_protocol() -> None:
    """The in-memory store can be used where an ActivityStore is expected."""
    store: ActivityStore = InMemoryActivityStore()
    store.add(make_activity("a"))
    assert store.get("a").id == "a"


def test_get_returns_copies() -> None:
    """Changing a returned activity does not change the stored one."""
    store = InMemoryActivityStore()
    store.add(make_activity("a"))
    copy = store.get("a")
    copy.message = "changed"
    assert store.get("a").message == ""


def test_duplicate_and_missing_ids_are_refused() -> None:
    """Adding twice, reading or updating a missing activity raise coded errors."""
    store = InMemoryActivityStore()
    store.add(make_activity("a"))
    with pytest.raises(ActivityError) as duplicate:
        store.add(make_activity("a"))
    assert duplicate.value.code is ActivityErrorCode.DUPLICATE_ID
    with pytest.raises(ActivityError) as missing:
        store.get("b")
    assert missing.value.code is ActivityErrorCode.NOT_FOUND
    with pytest.raises(ActivityError) as missing_update:
        store.update(make_activity("b"))
    assert missing_update.value.code is ActivityErrorCode.NOT_FOUND


def test_update_replaces() -> None:
    """An update is visible on the next read."""
    store = InMemoryActivityStore()
    store.add(make_activity("a"))
    changed = store.get("a")
    changed.status = ActivityStatus.RUNNING
    store.update(changed)
    assert store.get("a").status is ActivityStatus.RUNNING


def test_list_filters_and_orders_by_creation() -> None:
    """Listing filters by queue and status and returns the oldest first."""
    store = InMemoryActivityStore()
    store.add(make_activity("late", offset=5))
    store.add(make_activity("early", offset=1))
    store.add(make_activity("other", queue="io"))
    running = make_activity("running", offset=2)
    running.status = ActivityStatus.RUNNING
    store.add(running)
    assert [item.id for item in store.list_activities(queue="cpu")] == ["early", "running", "late"]
    waiting = store.list_activities(queue="cpu", statuses=(ActivityStatus.WAITING,))
    assert [item.id for item in waiting] == ["early", "late"]
    assert len(store.list_activities()) == 4


def test_concurrent_adds_are_all_kept() -> None:
    """Many threads can add at the same time."""
    store = InMemoryActivityStore()
    threads = [
        threading.Thread(target=store.add, args=(make_activity(f"a{number}"),)) for number in range(50)
    ]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert len(store.list_activities()) == 50
