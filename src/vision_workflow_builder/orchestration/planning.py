"""Plan a pipeline run: which blocks of the canvas run for a scope, why, and what refuses the run.

Contract: docs/design/13-slice1-contracts.md §7.1 (``POST …/pipeline/runs``) and §7.2. A plan lists the
blocks of the scope in run order, each with ``will_run``, its reason codes and its flags; the run endpoint
answers it for a dry run and stores it on the pipeline run otherwise (``orchestration/run_start.py``).

Decisions (B8b, working decisions, open to review):

- **Order.** Blocks run in topological order of the links; blocks that do not depend on each other keep
  their order in the document.
- **Scopes.** ``block``: the root block only. ``from``: the root block and every block downstream of it.
  ``all`` (Run pipeline): every block; a block that is up to date and whose upstream blocks do not run is
  listed with ``will_run`` false and the reason ``up_to_date``. ``selected``: the ticked ``block_ids``.
  ``skip_block_ids`` (unticked) are listed with ``will_run`` false and the reason ``skipped``.
- **Reasons.** A block that runs carries the reasons of its state: its stale reasons (13 §5.3) when it is
  stale, else its state (``never_run``, ``failed``, ``cancelled``, ``output_removed``, ``up_to_date``), plus
  ``upstream_will_run`` when an upstream block of the plan runs.
- **Flags.** ``gpu`` when an activity kind of the block can use a GPU, ``human`` when the block waits for a
  person; ``weights`` and ``licence`` are false in slice 1 (consents arrive with the blocks that need them).
- **Refusals**, in this order: ``project_archived``; ``pipeline_version_conflict`` (``version_number`` is
  not the latest canvas version, ``latest_number`` in params); ``pipeline_invalid`` (the saved canvas no
  longer validates against the registered blocks, with its issues); ``validation_error`` (a scope without
  its root or block ids, or naming unknown blocks); ``pipeline_run_active``; ``block_run_active``; then,
  block by block in run order, ``input_not_ready``: a required input without a link (``port``), a linked
  upstream block that neither runs in this plan nor has a done run (``port``, ``upstream_block_id``) or
  parameters that do not validate (``field``). The checks of the block services come last
  (``block_checks``: Import without a source folder gives ``input_not_ready`` with ``field``, Predict gives
  its own refusals). A dry run applies every refusal, so the preview shows what Run would refuse.
"""

from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from typing import Any

from pydantic import ValidationError
from sqlalchemy.orm import Session

from vision_workflow_builder.activities.kinds import KindRegistry
from vision_workflow_builder.blocks._registry import PIPELINE_BLOCKS
from vision_workflow_builder.core.errors import AppError
from vision_workflow_builder.orchestration.fingerprints import version_row
from vision_workflow_builder.orchestration.orchestrator import INPUT_NOT_READY
from vision_workflow_builder.orchestration.run_file_actions import BLOCK_RUN_ACTIVE
from vision_workflow_builder.orchestration.state import (
    ACTIVE_STATE_VALUES,
    BlockStateView,
    active_pipeline_run,
    newest_run,
    pipeline_state,
)
from vision_workflow_builder.pipeline.contract import BlockCatalogue, BlockManifest
from vision_workflow_builder.pipeline.document import PipelineDocument, PipelineEdge, parse_document
from vision_workflow_builder.pipeline.issues import PipelineDocumentError
from vision_workflow_builder.pipeline.launch import (
    BlockService,
    CheckedBlockService,
    LaunchRequest,
    UpstreamRun,
)
from vision_workflow_builder.pipeline.run_states import BlockRunState, RunScope
from vision_workflow_builder.pipeline.staleness import DerivedBlockState
from vision_workflow_builder.pipeline.validation import reachable_from, validate_pipeline
from vision_workflow_builder.projects.errors import ProjectError, ProjectErrorCode
from vision_workflow_builder.projects.service import load_active_project
from vision_workflow_builder.storage.pipeline_tables import PipelineVersion

PIPELINE_RUN_ACTIVE = "pipeline_run_active"
VALIDATION_ERROR = "validation_error"
SKIPPED = "skipped"
UPSTREAM_WILL_RUN = "upstream_will_run"
DONE_STATE_VALUES = (BlockRunState.DONE.value,)


@dataclass(frozen=True)
class RunRequest:
    """What the user asked to run.

    Attributes:
        version_number: Canvas version the client shows; it must be the latest.
        scope: ``block``, ``from``, ``all`` or ``selected``.
        root_block_id: Block a ``block`` or ``from`` run starts at.
        block_ids: Ticked blocks of a ``selected`` run.
        skip_block_ids: Unticked blocks, listed as ``skipped``.
    """

    version_number: int
    scope: RunScope
    root_block_id: str | None = None
    block_ids: tuple[str, ...] = ()
    skip_block_ids: tuple[str, ...] = ()


@dataclass(frozen=True)
class BlockFlags:
    """What the plan preview warns about for one block.

    Attributes:
        gpu: An activity kind of the block can use a GPU.
        human: The block waits for a person.
        weights: The run needs consent to download model weights (false in slice 1).
        licence: The run needs a licence acceptance (false in slice 1).
    """

    gpu: bool = False
    human: bool = False
    weights: bool = False
    licence: bool = False


@dataclass(frozen=True)
class PlanEntry:
    """One block of a plan.

    Attributes:
        block_id: Node id.
        will_run: Whether the run starts a block run for it.
        reasons: Reason codes (module docstring).
        flags: Its warnings.
    """

    block_id: str
    will_run: bool
    reasons: tuple[str, ...]
    flags: BlockFlags = field(default_factory=BlockFlags)

    def to_json(self) -> dict[str, Any]:
        """Describe the entry as the plan response and the stored ``plan`` hold it.

        Returns:
            ``{block_id, will_run, reasons, flags: {gpu, human, weights, licence}}``.
        """
        flags = self.flags
        return {
            "block_id": self.block_id,
            "will_run": self.will_run,
            "reasons": list(self.reasons),
            "flags": {
                "gpu": flags.gpu,
                "human": flags.human,
                "weights": flags.weights,
                "licence": flags.licence,
            },
        }


@dataclass(frozen=True)
class RunPlan:
    """A checked plan, ready to answer a dry run or to be written.

    Attributes:
        project_id: Owning project.
        request: What was asked.
        document: The canvas version the plan was made from.
        entries: Blocks of the scope in run order.
    """

    project_id: str
    request: RunRequest
    document: PipelineDocument
    entries: tuple[PlanEntry, ...]

    @property
    def running(self) -> tuple[str, ...]:
        """List the blocks that will run, in run order.

        Returns:
            Their node ids.
        """
        return tuple(entry.block_id for entry in self.entries if entry.will_run)


@dataclass(frozen=True)
class BlockCheck:
    """What a block service checks before a run is accepted.

    Attributes:
        request: The run as the service would launch it (no block run id yet; ``params`` only).
        upstream_ready: Whether every upstream run is already done, so ``request.upstream`` is complete;
            false when an upstream block runs in the same plan.
    """

    request: LaunchRequest
    upstream_ready: bool


def refusal(code: str, detail: str, **params: Any) -> AppError:  # noqa: ANN401 - JSON params
    """Build a refusal of the run endpoint.

    Args:
        code: Error code.
        detail: English explanation.
        **params: Values for the translated message.

    Returns:
        The error.
    """
    return AppError(code, params, detail)


def edges_into(document: PipelineDocument, node_id: str) -> list[PipelineEdge]:
    """List the links that end at a node, in document order.

    Args:
        document: The canvas.
        node_id: Node id.

    Returns:
        Its incoming links.
    """
    return [edge for edge in document.edges if edge.target.node == node_id]


def topological_order(document: PipelineDocument) -> list[str]:
    """Order the nodes so that every block comes after the blocks it reads from.

    Args:
        document: A canvas without loops.

    Returns:
        Node ids; independent blocks keep their document order.

    Raises:
        ValueError: If the links form a loop.
    """
    pending = [node.id for node in document.nodes]
    sources = {node_id: {edge.source.node for edge in edges_into(document, node_id)} for node_id in pending}
    placed: list[str] = []
    while pending:
        ready = next((node_id for node_id in pending if sources[node_id] <= set(placed)), None)
        if ready is None:
            raise ValueError("the canvas links form a loop")
        placed.append(ready)
        pending.remove(ready)
    return placed


def scope_blocks(document: PipelineDocument, request: RunRequest) -> set[str]:
    """Collect the blocks a scope covers, skipped ones included.

    Args:
        document: The canvas.
        request: What was asked.

    Returns:
        Node ids.

    Raises:
        AppError: ``validation_error`` (``field``) when a ``block`` or ``from`` run has no known root, or a
            ``selected`` run no ticked block or an unknown one.
    """
    ids = {node.id for node in document.nodes}
    if request.scope in (RunScope.BLOCK, RunScope.FROM_HERE):
        root = request.root_block_id
        if root is None or root not in ids:
            raise refusal(VALIDATION_ERROR, f"root block {root} is not on the canvas", field="root_block_id")
        if request.scope == RunScope.BLOCK:
            return {root}
        downstream: dict[str, list[str]] = {}
        for edge in document.edges:
            downstream.setdefault(edge.source.node, []).append(edge.target.node)
        return {root} | reachable_from(root, downstream)
    if request.scope == RunScope.SELECTED:
        if not request.block_ids or not set(request.block_ids) <= ids:
            raise refusal(VALIDATION_ERROR, "pick blocks of the canvas to run", field="block_ids")
        return set(request.block_ids)
    return ids


def block_flags(manifest: BlockManifest | None, kinds: KindRegistry) -> BlockFlags:
    """Give the warnings of a block.

    Args:
        manifest: Its manifest, if the block is registered.
        kinds: Registered activity kinds.

    Returns:
        Its flags.
    """
    if manifest is None:
        return BlockFlags()
    known = set(kinds.names())
    gpu = any(kinds.get(kind).supports_gpu for kind in manifest.activity_kinds if kind in known)
    return BlockFlags(gpu=gpu, human=manifest.human)


def state_reasons(view: BlockStateView | None) -> list[str]:
    """Give the reasons a block's state adds to its plan entry.

    Args:
        view: Its state, if known.

    Returns:
        Its stale reasons when stale, else its state.
    """
    if view is None:
        return [DerivedBlockState.NEVER_RUN.value]
    if view.state == DerivedBlockState.STALE.value:
        return list(view.stale_reasons)
    return [view.state]


def plan_entries(
    document: PipelineDocument,
    request: RunRequest,
    states: Mapping[str, BlockStateView],
    catalogue: BlockCatalogue,
    kinds: KindRegistry,
) -> tuple[PlanEntry, ...]:
    """List the blocks of a scope in run order with ``will_run``, reasons and flags.

    Args:
        document: The canvas.
        request: What was asked.
        states: The state of every block of the canvas.
        catalogue: Registered blocks.
        kinds: Registered activity kinds.

    Returns:
        The entries.
    """
    covered = scope_blocks(document, request)
    skipped = set(request.skip_block_ids)
    running: set[str] = set()
    entries: list[PlanEntry] = []
    for block_id in topological_order(document):
        if block_id not in covered:
            continue
        node = document.node(block_id)
        flags = block_flags(None if node is None else catalogue.get(node.block), kinds)
        if block_id in skipped:
            entries.append(PlanEntry(block_id, False, (SKIPPED,), flags))
            continue
        view = states.get(block_id)
        reasons = state_reasons(view)
        fed = any(edge.source.node in running for edge in edges_into(document, block_id))
        if fed:
            reasons.append(UPSTREAM_WILL_RUN)
        up_to_date = view is not None and view.state == DerivedBlockState.UP_TO_DATE.value
        will_run = request.scope != RunScope.ALL or fed or not up_to_date
        if will_run:
            running.add(block_id)
        entries.append(PlanEntry(block_id, will_run, tuple(reasons), flags))
    return tuple(entries)


def latest_document(
    session: Session, project_id: str, version_number: int, catalogue: BlockCatalogue
) -> PipelineDocument:
    """Read the canvas version a run plans from; it must be the latest and still valid.

    Args:
        session: Open session.
        project_id: Project identifier.
        version_number: The version the client shows.
        catalogue: Registered blocks.

    Returns:
        Its document.

    Raises:
        ProjectError: ``pipeline_version_conflict`` (``latest_number``) or ``pipeline_invalid`` (``issues``).
    """
    row = version_row(session, PipelineVersion, project_id, None)
    latest = None if row is None else row.number
    if row is None or latest != version_number:
        raise ProjectError(
            ProjectErrorCode.PIPELINE_VERSION_CONFLICT,
            f"canvas version {version_number} is not the latest ({latest})",
            {"project_id": project_id, "version_number": version_number, "latest_number": latest},
        )
    try:
        document = parse_document(row.document)
        issues = validate_pipeline(document, catalogue.port_catalog())
    except PipelineDocumentError as error:
        issues = list(error.issues)
    if issues:
        raise ProjectError(
            ProjectErrorCode.PIPELINE_INVALID,
            f"the pipeline has {len(issues)} issue(s) and cannot run",
            {"issues": [issue.to_json() for issue in issues]},
        )
    return document


def check_not_active(session: Session, project_id: str, block_ids: Iterable[str]) -> None:
    """Refuse a run while the project has a running pipeline run or a block to run has an active run.

    Args:
        session: Open session.
        project_id: Project identifier.
        block_ids: Blocks that will run.

    Raises:
        AppError: ``pipeline_run_active`` (``pipeline_run_id``) or ``block_run_active`` (``block_id``,
            ``block_run_id``).
    """
    active = active_pipeline_run(session, project_id)
    if active is not None:
        raise refusal(PIPELINE_RUN_ACTIVE, "a pipeline run is in progress", pipeline_run_id=active.id)
    for block_id in block_ids:
        row = newest_run(session, project_id, block_id, ACTIVE_STATE_VALUES)
        if row is not None:
            raise refusal(
                BLOCK_RUN_ACTIVE,
                f"block {block_id} is already running",
                block_id=block_id,
                block_run_id=row.id,
            )


def check_inputs(session: Session, plan: RunPlan, catalogue: BlockCatalogue) -> None:
    """Refuse a run when a block that runs lacks an input or valid parameters.

    Args:
        session: Open session.
        plan: The plan.
        catalogue: Registered blocks.

    Raises:
        AppError: ``input_not_ready`` for the first block, in run order, that cannot run.
    """
    running = set(plan.running)
    for block_id in plan.running:
        node = plan.document.node(block_id)
        manifest = None if node is None else catalogue.get(node.block)
        if node is None or manifest is None:  # pragma: no cover - the document was validated
            continue
        incoming = edges_into(plan.document, block_id)
        for port in manifest.ports.inputs:
            if port.required and not any(edge.target.port == port.name for edge in incoming):
                raise refusal(
                    INPUT_NOT_READY,
                    f"{block_id}: {port.name} is not linked",
                    block_id=block_id,
                    port=port.name,
                )
        for edge in incoming:
            upstream = edge.source.node
            if (
                upstream not in running
                and newest_run(session, plan.project_id, upstream, DONE_STATE_VALUES) is None
            ):
                raise refusal(
                    INPUT_NOT_READY,
                    f"{block_id}: {upstream} has no output",
                    block_id=block_id,
                    port=edge.target.port,
                    upstream_block_id=upstream,
                )
        try:
            manifest.params_model.model_validate(node.params)
        except ValidationError as error:
            location = ".".join(str(part) for part in error.errors()[0]["loc"]) or "params"
            raise refusal(
                INPUT_NOT_READY, f"{block_id}: invalid parameters", block_id=block_id, field=location
            ) from error


def build_plan(
    session: Session,
    project_id: str,
    request: RunRequest,
    catalogue: BlockCatalogue = PIPELINE_BLOCKS,
    kinds: KindRegistry | None = None,
) -> RunPlan:
    """Plan a run and apply every refusal that needs only the database.

    Args:
        session: Open session (a read session for a dry run, the write session before writing).
        project_id: Project identifier.
        request: What was asked.
        catalogue: Registered blocks.
        kinds: Registered activity kinds; the built-in ones by default.

    Returns:
        The plan.

    Raises:
        AppError: A refusal of the module docstring.
    """
    load_active_project(session, project_id)
    document = latest_document(session, project_id, request.version_number, catalogue)
    states = pipeline_state(session, project_id).blocks
    entries = plan_entries(document, request, states, catalogue, kinds or KindRegistry())
    plan = RunPlan(project_id, request, document, entries)
    check_not_active(session, project_id, plan.running)
    check_inputs(session, plan, catalogue)
    return plan


def block_checks(session: Session, plan: RunPlan) -> list[BlockCheck]:
    """Build what each block service checks for the blocks that run.

    Args:
        session: Open session.
        plan: A checked plan.

    Returns:
        One check per running block, in run order; its upstream runs are the last done runs of its
        upstream blocks when none of them runs in the plan.
    """
    running = set(plan.running)
    checks: list[BlockCheck] = []
    for block_id in plan.running:
        node = plan.document.node(block_id)
        if node is None:  # pragma: no cover - plan entries come from the document
            continue
        incoming = edges_into(plan.document, block_id)
        ready = not any(edge.source.node in running for edge in incoming)
        upstream: list[UpstreamRun] = []
        for edge in incoming if ready else ():
            run = newest_run(session, plan.project_id, edge.source.node, DONE_STATE_VALUES)
            if run is not None:
                upstream.append(
                    UpstreamRun(
                        edge.target.port, run.id, run.block_id, run.block_type, dict(run.outputs or {})
                    )
                )
        request = LaunchRequest(
            project_id=plan.project_id,
            block_run_id="",
            block_id=node.id,
            block_type=node.block_type,
            block_version=node.block_version,
            run_input={"params": dict(node.params)},
            upstream=tuple(upstream),
        )
        checks.append(BlockCheck(request, ready))
    return checks


def run_block_checks(checks: Iterable[BlockCheck], services: Mapping[str, BlockService]) -> None:
    """Ask each block service that can check a run to do so, in run order.

    Args:
        checks: What ``block_checks`` built.
        services: Block services by block type; a block without a checking service is not checked.

    Raises:
        AppError: The first refusal of a service.
    """
    for check in checks:
        service = services.get(check.request.block_type)
        if isinstance(service, CheckedBlockService):
            service.check(check.request, upstream_ready=check.upstream_ready)
