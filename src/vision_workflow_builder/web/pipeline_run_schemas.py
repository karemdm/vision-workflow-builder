"""Request and response schemas of the run endpoints: run or plan, and the plan preview.

Contract: docs/design/13-slice1-contracts.md §7.1 (``POST …/pipeline/runs``).
"""

from typing import Annotated

from pydantic import Field

from vision_workflow_builder.orchestration.planning import RunRequest
from vision_workflow_builder.pipeline.run_states import RunScope
from vision_workflow_builder.web.schemas import StrictModel

BlockId = Annotated[str, Field(min_length=1, max_length=200)]
MAX_BLOCKS = 1000
"""Most block ids one request may name."""


class RunPipelineRequest(StrictModel):
    """What the user asked to run.

    Attributes:
        version_number: Canvas version the client shows; it must be the latest.
        scope: ``block``, ``from``, ``all`` or ``selected``.
        root_block_id: Block a ``block`` or ``from`` run starts at.
        block_ids: Ticked blocks of a ``selected`` run.
        skip_block_ids: Unticked blocks, listed as skipped.
        dry_run: Answer the plan without running anything.
    """

    version_number: Annotated[int, Field(ge=1)]
    scope: RunScope
    root_block_id: BlockId | None = None
    block_ids: Annotated[list[BlockId], Field(max_length=MAX_BLOCKS)] = Field(default_factory=list)
    skip_block_ids: Annotated[list[BlockId], Field(max_length=MAX_BLOCKS)] = Field(default_factory=list)
    dry_run: bool = False

    def to_request(self) -> RunRequest:
        """Convert the body to the planner's request.

        Returns:
            The request.
        """
        return RunRequest(
            version_number=self.version_number,
            scope=self.scope,
            root_block_id=self.root_block_id,
            block_ids=tuple(self.block_ids),
            skip_block_ids=tuple(self.skip_block_ids),
        )


class PlanFlagsResponse(StrictModel):
    """What the plan preview warns about for one block.

    Attributes:
        gpu: An activity of the block can use a GPU.
        human: The block waits for a person.
        weights: The run needs consent to download model weights.
        licence: The run needs a licence acceptance.
    """

    gpu: bool
    human: bool
    weights: bool
    licence: bool


class PlanBlockResponse(StrictModel):
    """One block of a plan.

    Attributes:
        block_id: Node id.
        will_run: Whether the run starts a block run for it.
        reasons: Reason codes: stale reasons, the block state, ``upstream_will_run`` or ``skipped``.
        flags: Its warnings.
    """

    block_id: str
    will_run: bool
    reasons: list[str]
    flags: PlanFlagsResponse


class PlanResponse(StrictModel):
    """What a dry run answers.

    Attributes:
        blocks: Blocks of the scope in run order.
    """

    blocks: list[PlanBlockResponse]
