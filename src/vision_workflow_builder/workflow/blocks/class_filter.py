"""Class filter block: keep or drop the detections of chosen classes."""

from collections.abc import Mapping
from enum import StrEnum

from pydantic import BaseModel, ConfigDict

from vision_workflow_builder.workflow.errors import ValidationIssue, WorkflowErrorCode
from vision_workflow_builder.workflow.ports import DetectionsValue, PortKind, PortValueBase
from vision_workflow_builder.workflow.spec import (
    BlockCategory,
    BlockContext,
    BlockRef,
    BlockSpec,
    BlockType,
    PortSpec,
)


class FilterMode(StrEnum):
    """Whether the chosen classes are kept or dropped."""

    KEEP = "keep"
    DROP = "drop"


class ClassFilterParams(BaseModel):
    """Parameters of the class filter.

    Attributes:
        classes: Class ids the filter acts on.
        mode: ``keep`` passes only these classes; ``drop`` passes everything else.
    """

    model_config = ConfigDict(extra="forbid")
    classes: tuple[str, ...] = ()
    mode: FilterMode = FilterMode.KEEP


class ClassFilter(BlockType[ClassFilterParams]):
    """Keeps or drops the detections of the chosen classes."""

    spec = BlockSpec(
        BlockRef("class_filter", 1),
        BlockCategory.LOGIC,
        ClassFilterParams,
        inputs=(PortSpec("detections", PortKind.DETECTIONS),),
        outputs=(PortSpec("detections", PortKind.DETECTIONS),),
    )

    def referenced_classes(self, params: ClassFilterParams) -> frozenset[str]:
        """Return the chosen classes, which must reach the block.

        Validation refuses ids missing from the project catalog (unknown or archived) in both
        modes, so ``run`` never has to guess what such an id means.

        Args:
            params: Validated parameters.

        Returns:
            The chosen class ids.
        """
        return frozenset(params.classes)

    def output_classes(self, params: ClassFilterParams, context: BlockContext) -> frozenset[str]:
        """Return the classes that can still come out of the block.

        Args:
            params: Validated parameters.
            context: Node id and the classes around it.

        Returns:
            The chosen classes among the input classes (keep) or the input classes without them (drop).
        """
        chosen = frozenset(params.classes)
        if params.mode is FilterMode.KEEP:
            return context.input_classes & chosen
        return context.input_classes - chosen

    def validate(self, params: ClassFilterParams, context: BlockContext) -> list[ValidationIssue]:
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
        self, inputs: Mapping[str, PortValueBase], params: ClassFilterParams, context: BlockContext
    ) -> Mapping[str, PortValueBase]:
        """Filter the detections, keeping their order.

        Args:
            inputs: The ``detections`` input.
            params: Validated parameters.
            context: Node id and the classes around it.

        Returns:
            The ``detections`` output.
        """
        found = inputs["detections"]
        assert isinstance(found, DetectionsValue)
        chosen = frozenset(params.classes)
        wanted = params.mode is FilterMode.KEEP
        kept = tuple(item for item in found.items if (item.class_id in chosen) is wanted)
        return {"detections": DetectionsValue(items=kept)}
