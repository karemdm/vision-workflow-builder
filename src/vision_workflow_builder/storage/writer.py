"""Single-writer queue: one thread owns every write transaction."""

import queue
import threading
from collections.abc import Callable
from concurrent.futures import Future
from dataclasses import dataclass
from typing import Any

from sqlalchemy.orm import Session, sessionmaker

DEFAULT_MAX_BATCH = 64


class WriterClosedError(RuntimeError):
    """Raised when work is submitted to a writer that is shut down."""


@dataclass
class WriteTask:
    """A unit of write work and the future that receives its outcome."""

    function: Callable[[Session], Any]
    future: Future[Any]


class WriterQueue:
    """Runs write callables on one thread, batching them into short transactions.

    Each callable runs in its own savepoint, so one failure rolls back only that task; the batch is
    committed once and futures resolve after the commit.
    """

    def __init__(self, session_factory: sessionmaker[Session], max_batch: int = DEFAULT_MAX_BATCH) -> None:
        """Create a stopped writer.

        Args:
            session_factory: Factory of sessions used by the writer thread.
            max_batch: Maximum number of tasks committed together.
        """
        self._session_factory = session_factory
        self._max_batch = max(1, max_batch)
        self._queue: queue.Queue[WriteTask | None] = queue.Queue()
        self._lock = threading.Lock()
        self._thread: threading.Thread | None = None
        self._closed = False

    def start(self) -> None:
        """Start the writer thread (a no-op when already running)."""
        with self._lock:
            if self._thread is not None:
                return
            self._closed = False
            self._thread = threading.Thread(target=self._run, name="vwb-writer", daemon=True)
            self._thread.start()

    def submit[T](self, function: Callable[[Session], T]) -> Future[T]:
        """Queue a write callable.

        Args:
            function: Callable that receives the write session; do not commit inside it.

        Returns:
            A future with the callable's result, resolved after its transaction commits.

        Raises:
            WriterClosedError: If the writer is not running.
        """
        future: Future[T] = Future()
        with self._lock:
            if self._thread is None or self._closed:
                raise WriterClosedError("the writer is not running")
            self._queue.put(WriteTask(function, future))
        return future

    def shutdown(self, wait: bool = True) -> None:
        """Stop accepting work, finish what is queued and stop the thread.

        Args:
            wait: Whether to block until the thread has exited.
        """
        with self._lock:
            thread = self._thread
            if thread is None or self._closed:
                return
            self._closed = True
            self._queue.put(None)
        if wait:
            thread.join()
        with self._lock:
            self._thread = None

    def _run(self) -> None:
        """Process batches until the shutdown sentinel arrives."""
        running = True
        while running:
            first = self._queue.get()
            if first is None:
                return
            batch = [first]
            while len(batch) < self._max_batch:
                try:
                    item = self._queue.get_nowait()
                except queue.Empty:
                    break
                if item is None:
                    running = False
                    break
                batch.append(item)
            self._execute_batch(batch)

    def _execute_batch(self, batch: list[WriteTask]) -> None:
        """Run a batch in one transaction and resolve the futures.

        Args:
            batch: Tasks to run.
        """
        outcomes: list[tuple[WriteTask, Any, BaseException | None]] = []
        commit_error: BaseException | None = None
        with self._session_factory() as session:
            for task in batch:
                outcomes.append(self._run_task(session, task))
            try:
                session.commit()
            except Exception as commit_failure:
                session.rollback()
                commit_error = commit_failure
        for task, result, error in outcomes:
            failure = error or commit_error
            if failure is not None:
                task.future.set_exception(failure)
            else:
                task.future.set_result(result)

    @staticmethod
    def _run_task(session: Session, task: WriteTask) -> tuple[WriteTask, Any, BaseException | None]:
        """Run one task inside a savepoint.

        Args:
            session: Batch session.
            task: Task to run.

        Returns:
            The task, its result and the exception it raised, if any.
        """
        try:
            with session.begin_nested():
                return task, task.function(session), None
        except Exception as error:
            return task, None, error
