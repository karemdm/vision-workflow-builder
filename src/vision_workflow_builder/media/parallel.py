"""Run file work on a few threads and take the results back in input order.

Reading, hashing, copying and decoding files release the interpreter lock, so a small pool of threads goes
through a folder several times faster than one. Only that work is shared: the caller keeps the order, the
progress, the cancel check and every decision on its own thread, and takes the results in the order of the
inputs while the threads work a bounded number of inputs ahead. Pure library: the import worker and the
server both use it.

Adapted from karemdm/continuous-learning (Apache-2.0): ``data/media/image_parallel.py`` (thread count,
work-ahead window) and ``ImageIngest._run`` / ``_submit_ahead`` (ordered take, cancel of the inputs not
started).
"""

import os
from collections import deque
from collections.abc import Callable, Generator, Iterable
from concurrent.futures import Future, ThreadPoolExecutor

MAX_WORKERS = 8
AHEAD_PER_WORKER = 4
END_OF_INPUTS = object()


def worker_count(limit: int | None = None) -> int:
    """Choose how many threads file work uses: the cores, at least one, at most ``limit``.

    Args:
        limit: Upper bound; ``MAX_WORKERS`` when omitted.

    Returns:
        The number of threads.
    """
    return max(1, min(limit or MAX_WORKERS, os.cpu_count() or 1))


def ordered_map[T, R](
    function: Callable[[T], R],
    inputs: Iterable[T],
    *,
    workers: int | None = None,
    should_stop: Callable[[], bool] | None = None,
) -> Generator[R]:
    """Apply ``function`` to every input on a thread pool and yield the results in input order.

    At most ``workers * AHEAD_PER_WORKER`` inputs are given to the threads at a time, so memory stays bounded
    for any number of inputs. An exception raised by ``function`` is raised again when its result is taken.
    Closing the iterator early (or ``should_stop`` returning ``True``) cancels the inputs not started and
    waits for the running ones, so no thread outlives the iterator.

    Args:
        function: Work for one input; runs on a pool thread.
        inputs: The inputs, in order.
        workers: Number of threads; ``worker_count()`` when omitted.
        should_stop: Asked before each result is taken; ``True`` ends the iteration.

    Yields:
        The result of each input, in input order.
    """
    count = max(1, workers or worker_count())
    ahead = count * AHEAD_PER_WORKER
    upcoming = iter(inputs)
    pending: deque[Future[R]] = deque()
    pool = ThreadPoolExecutor(count, thread_name_prefix="vwb-files")
    try:
        while True:
            while len(pending) < ahead:
                value = next(upcoming, END_OF_INPUTS)
                if value is END_OF_INPUTS:
                    break
                pending.append(pool.submit(function, value))  # type: ignore[arg-type]
            if not pending or (should_stop is not None and should_stop()):
                return
            yield pending.popleft().result()
    finally:
        for future in pending:
            future.cancel()
        pool.shutdown(wait=True)
