"""Block specification: pinned ``type@version`` references, ports, parameters and the block interface.

A block type declares its input and output ports, a pydantic model for its parameters (whose JSON
Schema drives the inspector form), whether it is a model slot (it owns a class set) and how it reacts
to skipped inputs. Every block also accepts an optional boolean ``when`` input (its gate).
"""

import re
from abc import ABC, abstractmethod
from collections.abc import Mapping
from dataclasses import dataclass
from enum import StrEnum
from typing import Any

from pydantic import BaseModel, JsonValue

from vision_workflow_builder.workflow.errors import ValidationIssue, WorkflowError, WorkflowErrorCode
from vision_workflow_builder.workflow.ports import MERGEABLE_KINDS, PortKind, PortValueBase

BLOCK_TYPE_PATTERN = re.compile(r"^[a-z][a-z0-9_]*$")
"""Block type names: lowercase ASCII, digits and underscores, starting with a letter."""

PORT_NAME_PATTERN = re.compile(r"^[a-z][a-z0-9_]*$")
"""Port names follow the same rule as block type names."""

GATE_PORT = "when"
"""Name of the optional boolean input every block has; a false value skips the block."""


@dataclass(frozen=True, order=True)
class BlockRef:
    """A pinned block type and version, written ``type@version`` (e.g. ``detect@2``).

    Attributes:
        type: Block type name.
        version: Block version, a positive integer.
    """

    type: str
    version: int

    def __post_init__(self) -> None:
        """Check the name and the version.

        Raises:
            WorkflowError: ``INVALID_BLOCK_REF`` if the name or the version is invalid.
        """
        if not BLOCK_TYPE_PATTERN.fullmatch(self.type) or isinstance(self.version, bool) or self.version < 1:
            raise WorkflowError(
                WorkflowErrorCode.INVALID_BLOCK_REF, f"invalid block reference {self.type!r}@{self.version!r}"
            )

    @classmethod
    def parse(cls, text: str) -> "BlockRef":
        """Parse ``type@version``.

        Args:
            text: Reference such as ``"detect@2"``.

        Returns:
            The reference.

        Raises:
            WorkflowError: ``INVALID_BLOCK_REF`` if the text is malformed.
        """
        block_type, separator, version = text.partition("@")
        if not separator or not version.isascii() or not version.isdigit():
            raise WorkflowError(WorkflowErrorCode.INVALID_BLOCK_REF, f"invalid block reference {text!r}")
        return cls(block_type, int(version))

    def __str__(self) -> str:
        """Format as ``type@version``.

        Returns:
            The reference text.
        """
        return f"{self.type}@{self.version}"


class BlockCategory(StrEnum):
    """Catalog category of a block (docs/design/02-workflow-engine.md §3)."""

    INPUT = "input"
    PREPROCESS = "preprocess"
    MODEL = "model"
    LOGIC = "logic"
    REGIONS = "regions"
    VIDEO = "video"
    OUTPUT = "output"


class SkipPolicy(StrEnum):
    """What a block does when one of its data inputs is the empty value of a skipped branch.

    ``propagate``: the block does not run and outputs typed empty values marked with the same gate
    (model blocks). ``run``: the block runs and applies its own merge rule (Stitch and Attach labels
    pass the other inputs through, Output records the skip in the report).
    """

    PROPAGATE = "propagate"
    RUN = "run"


@dataclass(frozen=True)
class PortSpec:
    """A declared input or output port.

    Attributes:
        name: Port name, unique on its side of the block.
        kind: Kind of payload.
        required: Whether an input must be connected (ignored for outputs).
        multiple: Whether an input accepts several edges (their items are concatenated in a stable
            order before the block runs); only inputs of a list kind (see ``MERGEABLE_KINDS``).
    """

    name: str
    kind: PortKind
    required: bool = True
    multiple: bool = False


def check_ports(ref: BlockRef, side: str, ports: tuple[PortSpec, ...]) -> None:
    """Check the ports of one side of a block.

    Args:
        ref: Block the ports belong to, for messages.
        side: ``"input"`` or ``"output"``, for messages.
        ports: Ports to check.

    Raises:
        WorkflowError: ``INVALID_BLOCK_SPEC`` for a bad, duplicated or reserved port name.
    """
    names = [port.name for port in ports]
    for name in names:
        if not PORT_NAME_PATTERN.fullmatch(name) or name == GATE_PORT:
            raise WorkflowError(
                WorkflowErrorCode.INVALID_BLOCK_SPEC, f"{ref}: invalid or reserved {side} port name {name!r}"
            )
    if len(set(names)) != len(names):
        raise WorkflowError(WorkflowErrorCode.INVALID_BLOCK_SPEC, f"{ref}: duplicated {side} port names")
    for port in ports:
        if port.multiple and (side != "input" or port.kind not in MERGEABLE_KINDS):
            raise WorkflowError(
                WorkflowErrorCode.INVALID_BLOCK_SPEC,
                f"{ref}: port {port.name!r} cannot take several edges (only list-kind inputs can)",
            )


@dataclass(frozen=True)
class BlockSpec[P: BaseModel]:
    """Everything the engine needs to know about a block type without running it.

    Attributes:
        ref: Pinned ``type@version``.
        category: Catalog category; ``input`` blocks are the sources of a run.
        params_model: Pydantic model of the parameters.
        inputs: Declared input ports (the gate port is implicit).
        outputs: Declared output ports.
        class_slot: Whether the block is a model slot that owns a class set.
        skip_policy: Reaction to skipped data inputs.
        max_per_workflow: Most nodes of this block a workflow may hold, or ``None`` for no limit.
    """

    ref: BlockRef
    category: BlockCategory
    params_model: type[P]
    inputs: tuple[PortSpec, ...] = ()
    outputs: tuple[PortSpec, ...] = ()
    class_slot: bool = False
    skip_policy: SkipPolicy = SkipPolicy.PROPAGATE
    max_per_workflow: int | None = None

    def __post_init__(self) -> None:
        """Check the ports.

        Raises:
            WorkflowError: ``INVALID_BLOCK_SPEC`` for invalid ports, an input block with inputs, a
                block without outputs or a limit below one.
        """
        check_ports(self.ref, "input", self.inputs)
        check_ports(self.ref, "output", self.outputs)
        if not self.outputs:
            raise WorkflowError(WorkflowErrorCode.INVALID_BLOCK_SPEC, f"{self.ref}: a block needs an output")
        if self.max_per_workflow is not None and self.max_per_workflow < 1:
            raise WorkflowError(
                WorkflowErrorCode.INVALID_BLOCK_SPEC, f"{self.ref}: max_per_workflow must be at least 1"
            )
        if self.category is BlockCategory.INPUT and self.inputs:
            raise WorkflowError(
                WorkflowErrorCode.INVALID_BLOCK_SPEC, f"{self.ref}: input blocks take no input"
            )

    @property
    def is_source(self) -> bool:
        """Tell whether the block's outputs are supplied by the caller (an input block).

        Returns:
            ``True`` for the ``input`` category.
        """
        return self.category is BlockCategory.INPUT

    def input_port(self, name: str) -> PortSpec | None:
        """Find an input port, including the implicit gate port.

        Args:
            name: Port name.

        Returns:
            The port, or ``None`` when the block has no such input.
        """
        if name == GATE_PORT:
            return PortSpec(GATE_PORT, PortKind.BOOLEAN, required=False)
        return next((port for port in self.inputs if port.name == name), None)

    def output_port(self, name: str) -> PortSpec | None:
        """Find an output port.

        Args:
            name: Port name.

        Returns:
            The port, or ``None`` when the block has no such output.
        """
        return next((port for port in self.outputs if port.name == name), None)

    def params_schema(self) -> dict[str, Any]:
        """Return the JSON Schema of the parameters (drives the inspector form).

        Returns:
            The JSON Schema.
        """
        return self.params_model.model_json_schema()


@dataclass(frozen=True)
class InputOrigin:
    """Where a slice of a merged input came from (one edge of the input).

    Attributes:
        port: Input port name.
        node_id: Node that produced the items.
        block: Block ref of that node, as ``name@version``.
        count: How many items this edge contributed to the merged value.
    """

    port: str
    node_id: str
    block: str
    count: int


@dataclass(frozen=True)
class BlockContext:
    """What a block knows about its place in the workflow.

    Attributes:
        node_id: Id of the node being validated or run.
        class_set: Class ids of the node's own class set (model slots), else empty.
        input_classes: Class ids that can reach the node through its inputs.
        input_origins: Per edge of the data inputs, in the order the executor merged them, the node
            that produced it and how many items it gave (set at run time, empty when planning).
    """

    node_id: str
    class_set: frozenset[str] = frozenset()
    input_classes: frozenset[str] = frozenset()
    input_origins: tuple[InputOrigin, ...] = ()


class BlockType[P: BaseModel](ABC):
    """Interface every block implements; subclasses set ``spec`` at class level.

    Attributes:
        spec: The block specification.
    """

    spec: BlockSpec[P]

    def parse_params(self, raw: Mapping[str, JsonValue]) -> P:
        """Validate saved parameters, filling defaults.

        Args:
            raw: Parameters as stored in the workflow JSON.

        Returns:
            The validated parameters.

        Raises:
            pydantic.ValidationError: If the parameters are invalid.
        """
        return self.spec.params_model.model_validate(dict(raw))

    def validate(self, params: P, context: BlockContext) -> list[ValidationIssue]:
        """Check rules that the parameter schema alone cannot express.

        Args:
            params: Validated parameters.
            context: Node id and the classes around it.

        Returns:
            Problems found (``BLOCK_RULE`` by convention); empty by default.
        """
        return []

    def referenced_classes(self, params: P) -> frozenset[str]:
        """Return the class ids the parameters refer to (e.g. the classes a filter keeps).

        Args:
            params: Validated parameters.

        Returns:
            Class ids that must reach the node through its inputs; empty by default.
        """
        return frozenset()

    def output_classes(self, params: P, context: BlockContext) -> frozenset[str]:
        """Return the class ids the block's outputs can carry.

        Args:
            params: Validated parameters.
            context: Node id and the classes around it.

        Returns:
            The node's class set for a model slot, otherwise the classes of its inputs.
        """
        return context.class_set if self.spec.class_slot else context.input_classes

    @abstractmethod
    def run(
        self, inputs: Mapping[str, PortValueBase], params: P, context: BlockContext
    ) -> Mapping[str, PortValueBase]:
        """Compute the outputs of the block for one item.

        Args:
            inputs: Values of the connected data inputs, adapted to each input's kind.
            params: Validated parameters.
            context: Node id and the classes around it.

        Returns:
            One value per declared output port.
        """
