"""Access to the workspace database for HTTP handlers: reads on read sessions, writes on the writer."""

from collections.abc import Callable

from sqlalchemy.orm import Session, sessionmaker

from vision_workflow_builder.storage.writer import WriterQueue


class WorkspaceDatabase:
    """Runs service calls: reads in their own session, writes through the single writer."""

    def __init__(self, session_factory: sessionmaker[Session], writer: WriterQueue) -> None:
        """Create the accessor.

        Args:
            session_factory: Factory of read sessions.
            writer: The single writer of the database (already started).
        """
        self._session_factory = session_factory
        self._writer = writer

    def read[T](self, function: Callable[[Session], T]) -> T:
        """Run a read-only callable on a fresh session.

        Args:
            function: Callable that receives the read session; it must return plain values.

        Returns:
            The callable's result.
        """
        with self._session_factory() as session:
            return function(session)

    def write[T](self, function: Callable[[Session], T]) -> T:
        """Run a callable on the single writer and wait for its commit.

        Args:
            function: Callable that receives the write session; it must not commit.

        Returns:
            The callable's result.
        """
        return self._writer.submit(function).result()
