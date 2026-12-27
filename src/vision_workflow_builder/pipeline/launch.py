"""The seam between the orchestrator and the server side of a block: launch a run, collect its outputs.

The orchestrator (``orchestration/orchestrator.py``) decides *when* a block run starts; a block service
decides *how*: it turns a ``LaunchRequest`` into one activity of an existing kind (``data.import`` or
``workflow.run`` in slice 1, docs/design/13-slice1-contracts.md §4) and, once that activity is done, says
what the run produced. A service may also implement ``CheckedBlockService.check``, which the run endpoint
calls before it accepts a run (B8b), so a refusal is answered at once instead of failing the run later.
These types are pure so block folders can implement ``BlockService`` without
importing ``orchestration/`` (``tests/rules/test_layers.py``).
"""

from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Protocol, runtime_checkable

BLOCK_RUN_PARAM = "block_run_id"
"""Activity parameter that names the block run an activity was submitted for (13 §4, linking)."""


@dataclass(frozen=True)
class UpstreamRun:
    """One resolved input of a block run: the upstream run linked to one of its ports.

    Attributes:
        port: Input port of the block run.
        block_run_id: The upstream block run.
        block_id: Node id of the upstream block.
        block_type: Type of the upstream block.
        outputs: The upstream run's ``outputs`` (Import: ``{"task_ids": [...]}``).
    """

    port: str
    block_run_id: str
    block_id: str | None
    block_type: str
    outputs: Mapping[str, Any]


@dataclass(frozen=True)
class LaunchRequest:
    """Everything a block service needs to submit the activity of one block run.

    Attributes:
        project_id: Owning project.
        block_run_id: The block run to start.
        block_id: Node id of the block in the canvas document.
        block_type: Block type (``import_data``).
        block_version: Block version.
        run_input: The resolved-input snapshot ``input/input.json`` (13 §3), empty when it is missing.
        upstream: The done upstream runs, one per linked input.
    """

    project_id: str
    block_run_id: str
    block_id: str
    block_type: str
    block_version: int
    run_input: Mapping[str, Any]
    upstream: tuple[UpstreamRun, ...] = ()

    def activity_params(self, params: Mapping[str, Any]) -> dict[str, Any]:
        """Add the block run id to the parameters of the activity a service submits.

        Args:
            params: The activity parameters the service built.

        Returns:
            A copy with ``block_run_id`` set, so a restart can find the activity again (13 §4).
        """
        return {**params, BLOCK_RUN_PARAM: self.block_run_id}


@dataclass(frozen=True)
class BlockOutcome:
    """What a done block run produced.

    Attributes:
        outputs: Stored as the run's ``outputs`` (Predict: ``{"activity_id": ..., "summary": {...}}``).
        output_paths: Folders or files inside activity folders recorded as output artifacts (13 §3).
    """

    outputs: Mapping[str, Any]
    output_paths: tuple[Path, ...] = ()


class BlockService(Protocol):
    """The server side of one block type, as the orchestrator calls it."""

    def launch(self, request: LaunchRequest) -> str:
        """Submit the activity of a block run.

        Args:
            request: The run to start; its ``activity_params`` must be used for the activity.

        Returns:
            The id of the submitted activity.

        Raises:
            AppError: When the run cannot start (its inputs or parameters do not resolve); the run
                ends failed with that code.
        """
        ...

    def collect(self, request: LaunchRequest, activity: Mapping[str, Any]) -> BlockOutcome:
        """Read what a done activity produced for its block run.

        Args:
            request: The run, as it was launched.
            activity: The done activity as JSON values (``activity_to_dict``), with its ``result``.

        Returns:
            The run's outputs and output artifacts.

        Raises:
            AppError: When the result cannot be read; the run ends failed with that code.
        """
        ...


@runtime_checkable
class CheckedBlockService(Protocol):
    """A block service that can refuse a run before it is accepted."""

    def check(self, request: LaunchRequest, *, upstream_ready: bool) -> None:
        """Refuse a run whose parameters or inputs cannot work.

        Args:
            request: The run as it would be launched; ``block_run_id`` is empty and ``run_input`` holds
                only ``params``.
            upstream_ready: Whether every upstream run is already done, so ``request.upstream`` is
                complete; checks that need the upstream outputs are skipped otherwise.

        Raises:
            AppError: The refusal, answered by the run endpoint.
        """
        ...
