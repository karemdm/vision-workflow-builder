"""Condition (gate) block: open a branch only when enough detections of the chosen classes are present.

The block counts the detections whose class is any of ``classes`` and whose score reaches
``min_score``; the ``signal`` output is true when the count reaches ``min_count``. Wired to the
optional ``when`` port of another block, a false signal makes the executor skip that block (and,
by the merge rules, whatever depends on it), recording this node as the gate that skipped it
(docs/design/02-workflow-engine.md §5). The block itself has no gate logic: the executor owns it.
No code was copied from karemdm/activelabel or karemdm/continuous-learning.
"""

from collections.abc import Mapping

from pydantic import BaseModel, ConfigDict, Field

from vision_workflow_builder.workflow.errors import ValidationIssue, WorkflowErrorCode
from vision_workflow_builder.workflow.ports import BooleanValue, DetectionsValue, PortKind, PortValueBase
from vision_workflow_builder.workflow.spec import (
    BlockCategory,
    BlockContext,
    BlockRef,
    BlockSpec,
    BlockType,
    PortSpec,
)


class ConditionParams(BaseModel):
    """Parameters of the Condition block.

    Attributes:
        classes: Class ids looked for; a detection of any of them counts.
        min_count: How many matching detections open the gate (1 means "present").
        min_score: Detections scoring below this do not count (inclusive bound).
    """

    model_config = ConfigDict(extra="forbid")
    classes: tuple[str, ...] = ()
    min_count: int = Field(default=1, ge=1)
    min_score: float = Field(default=0.0, ge=0.0, le=1.0)


class Condition(BlockType[ConditionParams]):
    """Gate: true when at least ``min_count`` detections of the classes reach ``min_score``."""

    spec = BlockSpec(
        BlockRef("condition", 1),
        BlockCategory.LOGIC,
        ConditionParams,
        inputs=(PortSpec("detections", PortKind.DETECTIONS),),
        outputs=(PortSpec("signal", PortKind.BOOLEAN),),
    )

    def referenced_classes(self, params: ConditionParams) -> frozenset[str]:
        """Return the classes looked for, which must reach the block and exist in the project.

        Args:
            params: Validated parameters.

        Returns:
            The chosen class ids.
        """
        return frozenset(params.classes)

    def validate(self, params: ConditionParams, context: BlockContext) -> list[ValidationIssue]:
        """Refuse an empty selection.

        Args:
            params: Validated parameters.
            context: Node id and the classes around it.

        Returns:
            One issue when no class is chosen, else none.
        """
        if params.classes:
            return []
        return [
            ValidationIssue(
                WorkflowErrorCode.BLOCK_RULE,
                "choose at least one class",
                port="detections",
                param="classes",
                rule="classes_required",
            )
        ]

    def run(
        self, inputs: Mapping[str, PortValueBase], params: ConditionParams, context: BlockContext
    ) -> Mapping[str, PortValueBase]:
        """Count the matching detections and compare with ``min_count``.

        Args:
            inputs: The ``detections`` input.
            params: Validated parameters.
            context: Node id and the classes around it.

        Returns:
            The ``signal`` output.
        """
        found = inputs["detections"]
        assert isinstance(found, DetectionsValue)
        chosen = frozenset(params.classes)
        count = sum(1 for item in found.items if item.class_id in chosen and item.score >= params.min_score)
        return {"signal": BooleanValue(value=count >= params.min_count)}
