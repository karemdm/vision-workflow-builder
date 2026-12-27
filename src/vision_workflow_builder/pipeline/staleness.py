"""Fingerprint v1 and staleness: why a canvas block needs a run (docs/design/13-slice1-contracts.md §5.3).

``fingerprint = hash_json({type, version, params_hash, inputs, extra})``. ``inputs`` holds, per input port,
the sorted ids of the upstream block runs; ``extra`` is per block: Import keeps its normalised source,
target and sampling (never ``store_revision``: every import bumps it, so Import would always be stale);
Predict keeps the model id and SHA-256, the item graph number and hash (or ``"implicit"``) and the
project's ``store_revision``. The parts are stored on each run (``fingerprint_parts``) so the reasons a
block is stale can be named by comparing them. The node's ``ui`` never enters a fingerprint.

Everything here is pure: ``orchestration/fingerprints.py`` resolves the database facts (models, item
graphs, ``store_revision``) and ``orchestration/state.py`` reads the runs.
"""

import ntpath
import posixpath
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from datetime import datetime
from enum import StrEnum
from typing import Any

from vision_workflow_builder.pipeline.run_states import ACTIVE_BLOCK_RUN_STATES, BlockRunState
from vision_workflow_builder.workflow.hashing import hash_json

IMPORT_BLOCK = "import_data"
PREDICT_BLOCK = "predict"
IMPLICIT_GRAPH = "implicit"
"""The ``graph`` part of a Predict run that uses the graph its model's task implies."""
TYPE_PART = "type"
VERSION_PART = "version"
PARAMS_PART = "params_hash"
INPUTS_PART = "inputs"
EXTRA_PART = "extra"


class StaleReason(StrEnum):
    """A fingerprint part that changed since the block's last done run, in the order the UI lists them."""

    PARAMS_CHANGED = "params_changed"
    UPSTREAM_RAN = "upstream_ran"
    STORE_CHANGED = "store_changed"
    MODEL_CHANGED = "model_changed"
    GRAPH_CHANGED = "graph_changed"
    BLOCK_VERSION_CHANGED = "block_version_changed"
    ADOPTED_RUN = "adopted_run"


class DerivedBlockState(StrEnum):
    """Block states derived from the runs; the other block states are the run states (13 §2.4)."""

    NEVER_RUN = "never_run"
    UP_TO_DATE = "up_to_date"
    STALE = "stale"


REASON_ORDER = tuple(StaleReason)
EXTRA_REASONS: Mapping[str, StaleReason] = {
    "model": StaleReason.MODEL_CHANGED,
    "graph": StaleReason.GRAPH_CHANGED,
    "store_revision": StaleReason.STORE_CHANGED,
}
"""Reason of each ``extra`` key; any other key (Import's source, target, sampling) is ``params_changed``."""
ENDED_WITHOUT_OUTPUT = frozenset(
    {BlockRunState.FAILED, BlockRunState.CANCELLED, BlockRunState.OUTPUT_REMOVED}
)
"""States of a last run that the block shows as they are, whatever its fingerprint says."""


@dataclass(frozen=True)
class RunFacts:
    """What staleness reads from one stored block run.

    Attributes:
        id: Block run id.
        state: Its run state.
        adopted: Whether lazy conversion created it.
        fingerprint: Its fingerprint v1; ``None`` for an adopted Predict run.
        fingerprint_parts: The parts the fingerprint was hashed from.
        finished_at: End time, if finished.
        error: ``{code, message, params}`` of a run that did not succeed.
    """

    id: str
    state: BlockRunState
    adopted: bool = False
    fingerprint: str | None = None
    fingerprint_parts: Mapping[str, Any] = field(default_factory=dict)
    finished_at: datetime | None = None
    error: Mapping[str, Any] | None = None


@dataclass(frozen=True)
class BlockStatus:
    """The derived state of one block and, when stale, why.

    Attributes:
        state: A ``DerivedBlockState`` or a run state value.
        stale_reasons: Set only when ``state`` is ``stale``.
    """

    state: str
    stale_reasons: tuple[StaleReason, ...] = ()


def params_hash(params: Mapping[str, Any]) -> str:
    """Hash a node's parameters as saved in the canvas document.

    Args:
        params: The node's ``params``.

    Returns:
        The SHA-256 digest of their canonical JSON.
    """
    return hash_json(dict(params))


def normalise_source(source: object) -> str | None:
    """Normalise an Import source path so spelling differences do not make the block stale.

    Separators and ``.``/``..`` segments are folded; a Windows path (drive or backslash) is compared
    case-insensitively, as Windows does. No file system access happens.

    Args:
        source: The ``source_path`` parameter.

    Returns:
        The normalised path, or ``None`` when no source is set.
    """
    if not isinstance(source, str) or not source.strip():
        return None
    text = source.strip()
    if "\\" in text or ntpath.splitdrive(text)[0]:
        return ntpath.normcase(ntpath.normpath(text))
    return posixpath.normpath(text)


def import_extra(params: Mapping[str, Any]) -> dict[str, Any]:
    """Build the ``extra`` part of an Import block.

    Args:
        params: The node's ``params``.

    Returns:
        ``{"source", "target", "sampling"}``; ``store_revision`` is left out on purpose.
    """
    return {
        "source": normalise_source(params.get("source_path")),
        "target": params.get("target"),
        "sampling": params.get("sampling"),
    }


def predict_extra(
    model: tuple[str, str] | None, graph: tuple[int, str] | str | None, store_revision: int
) -> dict[str, Any]:
    """Build the ``extra`` part of a Predict block from resolved facts.

    Args:
        model: Model id and SHA-256, or ``None`` when no model is picked or it is gone.
        graph: Item graph number and content hash, ``"implicit"``, or ``None`` when the version is gone.
        store_revision: The project's ``store_revision``.

    Returns:
        ``{"model", "graph", "store_revision"}`` as JSON values.
    """
    return {
        "model": None if model is None else list(model),
        "graph": list(graph) if isinstance(graph, tuple) else graph,
        "store_revision": store_revision,
    }


def fingerprint_parts(
    block_type: str,
    block_version: int,
    params: Mapping[str, Any],
    inputs: Mapping[str, Iterable[str]],
    extra: Mapping[str, Any],
) -> dict[str, Any]:
    """Assemble the parts of a fingerprint v1.

    Args:
        block_type: Block type.
        block_version: Block version the node pins.
        params: The node's ``params``.
        inputs: Upstream block run ids per input port; ports without a run are left out.
        extra: The block's ``extra`` part.

    Returns:
        ``{type, version, params_hash, inputs, extra}`` with sorted run ids per port.
    """
    ports = {port: sorted(set(ids)) for port, ids in inputs.items()}
    return {
        TYPE_PART: block_type,
        VERSION_PART: block_version,
        PARAMS_PART: params_hash(params),
        INPUTS_PART: {port: ids for port, ids in sorted(ports.items()) if ids},
        EXTRA_PART: dict(extra),
    }


def fingerprint(parts: Mapping[str, Any]) -> str:
    """Hash fingerprint parts.

    Args:
        parts: What ``fingerprint_parts`` returns.

    Returns:
        The fingerprint v1.
    """
    return hash_json(dict(parts))


def part_reasons(current: Mapping[str, Any], last: Mapping[str, Any]) -> set[StaleReason]:
    """Name the parts that differ between two fingerprints.

    Args:
        current: Parts of the block as it is now.
        last: Parts stored on its last done run.

    Returns:
        One reason per changed part; a changed block type counts as a changed block version.
    """
    reasons: set[StaleReason] = set()
    if current.get(TYPE_PART) != last.get(TYPE_PART) or current.get(VERSION_PART) != last.get(VERSION_PART):
        reasons.add(StaleReason.BLOCK_VERSION_CHANGED)
    if current.get(PARAMS_PART) != last.get(PARAMS_PART):
        reasons.add(StaleReason.PARAMS_CHANGED)
    if current.get(INPUTS_PART) != last.get(INPUTS_PART):
        reasons.add(StaleReason.UPSTREAM_RAN)
    now = current.get(EXTRA_PART) or {}
    before = last.get(EXTRA_PART) or {}
    for key in set(now) | set(before):
        if now.get(key) != before.get(key):
            reasons.add(EXTRA_REASONS.get(key, StaleReason.PARAMS_CHANGED))
    return reasons


def stale_reasons(current: Mapping[str, Any], last_done: RunFacts) -> tuple[StaleReason, ...]:
    """Tell why a block whose last run is done needs a run again.

    Args:
        current: Parts of the block as it is now.
        last_done: Its last done run.

    Returns:
        The reasons in ``StaleReason`` order; empty when the block is up to date. An adopted run
        without a fingerprint gives only ``adopted_run``; a fingerprint that differs although no part
        does (written by other code) gives ``params_changed``.
    """
    if last_done.fingerprint is None and last_done.adopted:
        return (StaleReason.ADOPTED_RUN,)
    if last_done.fingerprint == fingerprint(current):
        return ()
    reasons = part_reasons(current, last_done.fingerprint_parts) or {StaleReason.PARAMS_CHANGED}
    return tuple(reason for reason in REASON_ORDER if reason in reasons)


def block_status(
    current: Mapping[str, Any],
    active: BlockRunState | None,
    last_finished: RunFacts | None,
    last_done: RunFacts | None,
) -> BlockStatus:
    """Derive the state a canvas block shows.

    Order: an active run gives its state; else a last run that failed, was cancelled or lost its
    output gives that state; else no done run gives ``never_run``; else the fingerprint decides between
    ``up_to_date`` and ``stale``.

    Args:
        current: Parts of the block as it is now.
        active: State of its newest unfinished run (``running`` already derived from the activity).
        last_finished: Its newest finished run.
        last_done: Its newest run in ``done``.

    Returns:
        The state and, when stale, the reasons.

    Raises:
        ValueError: If ``active`` is a finished state.
    """
    if active is not None:
        if active not in ACTIVE_BLOCK_RUN_STATES:
            raise ValueError(f"{active.value} is not an active run state")
        return BlockStatus(active.value)
    if last_finished is not None and last_finished.state in ENDED_WITHOUT_OUTPUT:
        return BlockStatus(last_finished.state.value)
    if last_done is None:
        return BlockStatus(DerivedBlockState.NEVER_RUN.value)
    reasons = stale_reasons(current, last_done)
    if not reasons:
        return BlockStatus(DerivedBlockState.UP_TO_DATE.value)
    return BlockStatus(DerivedBlockState.STALE.value, reasons)
