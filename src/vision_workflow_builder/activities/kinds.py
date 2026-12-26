"""Registry of activity kinds: which worker runs each kind and which queue it needs."""

import threading
from collections.abc import Iterable
from dataclasses import dataclass

from vision_workflow_builder.activities.errors import ActivityError, ActivityErrorCode
from vision_workflow_builder.activities.models import ResumeLevel
from vision_workflow_builder.activities.queues import ActivityNeeds

DEBUG_SLEEP_KIND = "debug.sleep"
DATA_IMPORT_KIND = "data.import"
WORKFLOW_RUN_KIND = "workflow.run"
WORKFLOW_TEST_KIND = "workflow.test"
WORKERS_PACKAGE = "vision_workflow_builder.workers"


@dataclass(frozen=True)
class WorkerKind:
    """How activities of one kind are run.

    Attributes:
        name: Kind name stored on the activity, e.g. ``"debug.sleep"``.
        entry: Arguments after the interpreter, e.g. ``("-m", "package.module")``.
        needs: Main resource it needs, used to choose its queue.
        supports_gpu: Whether it can run on a GPU.
        resumable: How much progress survives an interruption.
    """

    name: str
    entry: tuple[str, ...]
    needs: ActivityNeeds
    supports_gpu: bool = False
    resumable: ResumeLevel = ResumeLevel.NO


DEBUG_SLEEP = WorkerKind(
    name=DEBUG_SLEEP_KIND,
    entry=("-m", f"{WORKERS_PACKAGE}.debug_sleep"),
    needs=ActivityNeeds.LIGHT,
)
DATA_IMPORT = WorkerKind(
    name=DATA_IMPORT_KIND,
    entry=("-m", f"{WORKERS_PACKAGE}.import_data"),
    needs=ActivityNeeds.IO,
    resumable=ResumeLevel.NO,
)
WORKFLOW_RUN = WorkerKind(
    name=WORKFLOW_RUN_KIND,
    entry=("-m", f"{WORKERS_PACKAGE}.run_workflow"),
    needs=ActivityNeeds.COMPUTE,
    resumable=ResumeLevel.EXACT,
)
# A test on a sample from the editor: the same worker on one item, kept apart from the predictions.
WORKFLOW_TEST = WorkerKind(
    name=WORKFLOW_TEST_KIND,
    entry=("-m", f"{WORKERS_PACKAGE}.run_workflow"),
    needs=ActivityNeeds.COMPUTE,
    resumable=ResumeLevel.NO,
)
BUILTIN_KINDS: tuple[WorkerKind, ...] = (DEBUG_SLEEP, DATA_IMPORT, WORKFLOW_RUN, WORKFLOW_TEST)


class KindRegistry:
    """Thread-safe mapping of kind names to their worker definition."""

    def __init__(self, kinds: Iterable[WorkerKind] = BUILTIN_KINDS) -> None:
        """Create the registry.

        Args:
            kinds: Kinds registered from the start; the built-in ones by default.
        """
        self._lock = threading.Lock()
        self._kinds: dict[str, WorkerKind] = {}
        for kind in kinds:
            self.register(kind)

    def register(self, kind: WorkerKind) -> None:
        """Register a kind, replacing an earlier definition with the same name.

        Args:
            kind: Kind to register.
        """
        with self._lock:
            self._kinds[kind.name] = kind

    def get(self, name: str) -> WorkerKind:
        """Return the definition of a kind.

        Args:
            name: Kind name.

        Returns:
            Its definition.

        Raises:
            ActivityError: With ``UNKNOWN_KIND`` when the kind is not registered.
        """
        with self._lock:
            kind = self._kinds.get(name)
        if kind is None:
            raise ActivityError(ActivityErrorCode.UNKNOWN_KIND, f"activity kind {name!r} is not registered")
        return kind

    def names(self) -> list[str]:
        """List the registered kind names.

        Returns:
            Sorted names.
        """
        with self._lock:
            return sorted(self._kinds)
