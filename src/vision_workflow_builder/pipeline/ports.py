"""Dataset-level port kinds of the project canvas and the ports a block type declares.

These kinds are separate from the per-item kinds of ``workflow/ports.py`` (image, detections and the
rest); the two sets never mix on one canvas (docs/design/10-project-pipeline.md §2.2). Slice 1 has
``items``, ``model`` and ``predictions``; ``findings``, ``dataset`` and ``metrics`` arrive with their
blocks (docs/design/13-slice1-contracts.md §8.1).
"""

from dataclasses import dataclass
from enum import StrEnum


class PipelinePortKind(StrEnum):
    """Kind of data a canvas port carries; two ports link only when their kinds are equal."""

    ITEMS = "items"
    MODEL = "model"
    PREDICTIONS = "predictions"


MANY_LINK_KINDS = frozenset({PipelinePortKind.ITEMS})
"""Input kinds that accept several links (their item sets are joined, without repeats)."""


def kinds_connect(output: PipelinePortKind, target: PipelinePortKind) -> bool:
    """Tell whether an output of one kind may link to an input of another.

    Args:
        output: Kind of the output port.
        target: Kind of the input port.

    Returns:
        ``True`` only for equal kinds: the canvas has no adapters.
    """
    return output is target


@dataclass(frozen=True)
class PipelinePort:
    """A declared input or output port of a block type.

    Attributes:
        name: Port name, unique on its side of the block.
        kind: Kind of data the port carries.
        required: Whether an input must be linked before the block can run (ignored for outputs).
    """

    name: str
    kind: PipelinePortKind
    required: bool = True

    @property
    def many(self) -> bool:
        """Tell whether the port, as an input, accepts several links.

        Returns:
            ``True`` for the kinds in ``MANY_LINK_KINDS``.
        """
        return self.kind in MANY_LINK_KINDS


@dataclass(frozen=True)
class BlockPorts:
    """The input and output ports of one block type and version, as validation needs them.

    Attributes:
        inputs: Declared input ports.
        outputs: Declared output ports.
    """

    inputs: tuple[PipelinePort, ...] = ()
    outputs: tuple[PipelinePort, ...] = ()

    def input(self, name: str) -> PipelinePort | None:
        """Find an input port by name.

        Args:
            name: Port name.

        Returns:
            The port, or ``None`` when the block has no such input.
        """
        return next((port for port in self.inputs if port.name == name), None)

    def output(self, name: str) -> PipelinePort | None:
        """Find an output port by name.

        Args:
            name: Port name.

        Returns:
            The port, or ``None`` when the block has no such output.
        """
        return next((port for port in self.outputs if port.name == name), None)
