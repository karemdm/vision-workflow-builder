"""Registry of block types, keyed by their pinned ``type@version``."""

from collections.abc import Iterable, Iterator
from typing import Any

from vision_workflow_builder.workflow.errors import WorkflowError, WorkflowErrorCode
from vision_workflow_builder.workflow.spec import BlockRef, BlockType


class BlockRegistry:
    """The block types a workflow can use; several versions of one type live side by side."""

    def __init__(self, blocks: Iterable[BlockType[Any]] = ()) -> None:
        """Create the registry.

        Args:
            blocks: Block types to register at once.
        """
        self._blocks: dict[BlockRef, BlockType[Any]] = {}
        for block in blocks:
            self.register(block)

    def register(self, block: BlockType[Any]) -> None:
        """Add a block type.

        Args:
            block: Block type to add.

        Raises:
            WorkflowError: ``DUPLICATE_BLOCK`` if its ``type@version`` is already registered.
        """
        ref = block.spec.ref
        if ref in self._blocks:
            raise WorkflowError(WorkflowErrorCode.DUPLICATE_BLOCK, f"block {ref} is already registered")
        self._blocks[ref] = block

    def find(self, ref: BlockRef) -> BlockType[Any] | None:
        """Look up a block type.

        Args:
            ref: Pinned reference.

        Returns:
            The block type, or ``None`` when unknown.
        """
        return self._blocks.get(ref)

    def get(self, ref: BlockRef) -> BlockType[Any]:
        """Look up a block type that must exist.

        Args:
            ref: Pinned reference.

        Returns:
            The block type.

        Raises:
            WorkflowError: ``UNKNOWN_BLOCK`` if it is not registered.
        """
        block = self._blocks.get(ref)
        if block is None:
            raise WorkflowError(WorkflowErrorCode.UNKNOWN_BLOCK, f"block {ref} is not registered")
        return block

    def versions(self, block_type: str) -> tuple[int, ...]:
        """List the registered versions of a block type.

        Args:
            block_type: Block type name.

        Returns:
            Versions in increasing order; empty when the type is unknown.
        """
        return tuple(sorted(ref.version for ref in self._blocks if ref.type == block_type))

    def latest(self, block_type: str) -> BlockRef:
        """Return the newest registered version of a block type.

        Args:
            block_type: Block type name.

        Returns:
            Its newest reference.

        Raises:
            WorkflowError: ``UNKNOWN_BLOCK`` if no version is registered.
        """
        versions = self.versions(block_type)
        if not versions:
            raise WorkflowError(
                WorkflowErrorCode.UNKNOWN_BLOCK, f"block type {block_type!r} is not registered"
            )
        return BlockRef(block_type, versions[-1])

    def __contains__(self, ref: object) -> bool:
        """Tell whether a reference is registered.

        Args:
            ref: Reference to look up.

        Returns:
            ``True`` when registered.
        """
        return ref in self._blocks

    def __iter__(self) -> Iterator[BlockType[Any]]:
        """Iterate over the block types ordered by reference.

        Yields:
            Each block type.
        """
        for ref in sorted(self._blocks):
            yield self._blocks[ref]

    def __len__(self) -> int:
        """Count the registered block types.

        Returns:
            The number of ``type@version`` entries.
        """
        return len(self._blocks)
