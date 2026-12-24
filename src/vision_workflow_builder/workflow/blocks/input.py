"""Input block: the entry point of a workflow, one image per run.

The block is a source (category ``input``): it is never run. The caller supplies its ``image`` output
for each item, an image or a video frame, and the content hash of that item enters the Merkle cache
keys of everything downstream (docs/design/02-workflow-engine.md section 5). A workflow holds at most
one Input block (``max_per_workflow``). No code was copied from karemdm/activelabel or
karemdm/continuous-learning, which have no workflow engine.
"""

from collections.abc import Mapping

from pydantic import BaseModel, ConfigDict

from vision_workflow_builder.workflow.errors import WorkflowError, WorkflowErrorCode
from vision_workflow_builder.workflow.ports import PortKind, PortValueBase
from vision_workflow_builder.workflow.spec import (
    BlockCategory,
    BlockContext,
    BlockRef,
    BlockSpec,
    BlockType,
    PortSpec,
)


class InputParams(BaseModel):
    """Parameters of the Input block: none."""

    model_config = ConfigDict(extra="forbid")


class Input(BlockType[InputParams]):
    """Entry point: supplies the image (or video frame) of the item being run."""

    spec = BlockSpec(
        BlockRef("input", 1),
        BlockCategory.INPUT,
        InputParams,
        outputs=(PortSpec("image", PortKind.IMAGE),),
        max_per_workflow=1,
    )

    def run(
        self, inputs: Mapping[str, PortValueBase], params: InputParams, context: BlockContext
    ) -> Mapping[str, PortValueBase]:
        """Refuse to run: the values of an input block come from the caller.

        Args:
            inputs: Unused.
            params: Unused.
            context: Block context, for the node id.

        Returns:
            Never returns.

        Raises:
            WorkflowError: Always, ``BLOCK_FAILED``; the executor never runs source blocks.
        """
        raise WorkflowError(
            WorkflowErrorCode.BLOCK_FAILED,
            "an input block is not run, its values come from the item",
            node_id=context.node_id,
        )
