"""Tests for vision_workflow_builder.media.parallel."""

import threading
from contextlib import closing

import pytest

from vision_workflow_builder.media import parallel
from vision_workflow_builder.media.parallel import ordered_map, worker_count


@pytest.mark.parametrize(
    ("cores", "limit", "expected"),
    [(None, None, 1), (1, None, 1), (4, None, 4), (64, None, 8), (64, 3, 3)],
)
def test_worker_count_is_bounded_by_the_cores_and_the_limit(
    monkeypatch: pytest.MonkeyPatch, cores: int | None, limit: int | None, expected: int
) -> None:
    """At least one thread, at most the cores and at most the limit (8 by default)."""
    monkeypatch.setattr(parallel.os, "cpu_count", lambda: cores)
    assert worker_count(limit) == expected


def pool_threads() -> list[str]:
    """List the live threads of the file pool.

    Returns:
        Their names.
    """
    return [thread.name for thread in threading.enumerate() if thread.name.startswith("vwb-files")]


def test_results_come_back_in_input_order_and_the_pool_ends() -> None:
    """Many more inputs than the work-ahead window keep their order; no thread outlives the iteration."""
    assert list(ordered_map(lambda value: value * 2, range(500), workers=4)) == [2 * n for n in range(500)]
    assert list(ordered_map(str, [])) == []
    assert pool_threads() == []


def test_an_error_is_raised_when_its_result_is_taken() -> None:
    """The results before the failing input are yielded first."""
    taken: list[float] = []
    with pytest.raises(ZeroDivisionError), closing(ordered_map(lambda value: 1 / value, [1, 2, 0, 4])) as out:
        taken.extend(out)
    assert taken == [1.0, 0.5]
    assert pool_threads() == []


def test_a_stop_cancels_the_inputs_not_started(monkeypatch: pytest.MonkeyPatch) -> None:
    """With one thread and a window of one, a stop after the first result leaves most inputs untouched."""
    monkeypatch.setattr(parallel, "AHEAD_PER_WORKER", 1)
    calls: list[int] = []
    taken = list(ordered_map(calls.append, range(100), workers=1, should_stop=lambda: len(calls) >= 1))
    assert len(taken) <= 1 and len(calls) <= 2
    assert pool_threads() == []


def test_closing_early_waits_for_the_running_inputs() -> None:
    """Leaving the loop early cancels the rest and joins the threads."""
    calls: list[int] = []
    with closing(ordered_map(calls.append, range(1000), workers=2)) as results:
        next(results)
    assert len(calls) < 1000 and pool_threads() == []
