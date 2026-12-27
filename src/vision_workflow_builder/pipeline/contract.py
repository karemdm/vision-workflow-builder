"""The block contract: what every canvas block declares, and the catalogue that holds them.

A block's manifest (docs/design/10-project-pipeline.md §9.2, docs/design/13-slice1-contracts.md §7.1)
gives its type and version, palette category, ports, parameter model, i18n keys, whether it waits for a
person, the parameters its node summary shows, the blocks the canvas suggests after it and the activity
kinds it submits. Manifests are pure data; the server side of a block (resolve inputs, submit, apply
results) lives in its own service module.
"""

from collections.abc import Iterable, Iterator, Mapping
from dataclasses import dataclass
from enum import StrEnum
from typing import Any

from pydantic import BaseModel

from vision_workflow_builder.pipeline.ports import BlockPorts, PipelinePort

ParamsModel = type[BaseModel]
"""A block's parameter model (named here: a manifest field called ``type`` hides the builtin)."""


class PipelineBlockCategory(StrEnum):
    """Palette group of a canvas block (docs/design/10-project-pipeline.md §3.1)."""

    DATA = "data"
    CURATION = "curation"
    LABELING = "labeling"
    INFERENCE = "inference"
    DATASETS = "datasets"
    MODELS = "models"


@dataclass(frozen=True)
class BlockI18n:
    """The i18n keys the canvas translates for a block.

    Attributes:
        name: Key of the block's name.
        description: Key of its one-line purpose.
        run_label: Key of the label that replaces "Run block", or ``None`` for the default.
    """

    name: str
    description: str
    run_label: str | None = None


@dataclass(frozen=True)
class BlockManifest:
    """Everything the canvas and the orchestrator need to know about one block type and version.

    Attributes:
        type: Block type name (``import_data``).
        version: Block version; a saved node pins ``type@version``.
        category: Palette group.
        ports: Declared input and output ports.
        params_model: Pydantic model of the node's parameters.
        i18n: Translation keys of the name, purpose and run label.
        human: Whether the block waits for a person instead of running an activity.
        summary_fields: Parameter names the node shows under its title, in order.
        suggested_next: Block types the Next chips offer after this block, best first.
        activity_kinds: Activity kinds a run of this block submits.
    """

    type: str
    version: int
    category: PipelineBlockCategory
    ports: BlockPorts
    params_model: ParamsModel
    i18n: BlockI18n
    human: bool = False
    summary_fields: tuple[str, ...] = ()
    suggested_next: tuple[str, ...] = ()
    activity_kinds: tuple[str, ...] = ()

    @property
    def ref(self) -> str:
        """Return the pinned reference a canvas node uses.

        Returns:
            ``type@version``.
        """
        return f"{self.type}@{self.version}"

    def params_schema(self) -> dict[str, Any]:
        """Return the JSON schema of the parameters, for the Parameters panel.

        Returns:
            The schema of ``params_model``.
        """
        return self.params_model.model_json_schema()

    def default_params(self) -> dict[str, Any]:
        """Return the parameters a newly added node starts with.

        Returns:
            The JSON form of the parameter model built with no values.
        """
        return self.params_model().model_dump(mode="json")


def port_json(port: PipelinePort) -> dict[str, Any]:
    """Describe a port for the catalogue.

    Args:
        port: The port.

    Returns:
        ``{name, kind, many, required}``.
    """
    return {"name": port.name, "kind": str(port.kind), "many": port.many, "required": port.required}


def manifest_json(manifest: BlockManifest) -> dict[str, Any]:
    """Describe a block for ``GET /api/v1/blocks/pipeline`` (docs/design/13-slice1-contracts.md §7.1).

    Args:
        manifest: The block manifest.

    Returns:
        The catalogue entry; ``i18n.run_label`` is left out when the block keeps "Run block".
    """
    i18n = {"name": manifest.i18n.name, "description": manifest.i18n.description}
    if manifest.i18n.run_label is not None:
        i18n["run_label"] = manifest.i18n.run_label
    return {
        "type": manifest.type,
        "version": manifest.version,
        "category": str(manifest.category),
        "ports": {
            "inputs": [port_json(port) for port in manifest.ports.inputs],
            "outputs": [port_json(port) for port in manifest.ports.outputs],
        },
        "params_schema": manifest.params_schema(),
        "i18n": i18n,
        "human": manifest.human,
        "summary_fields": list(manifest.summary_fields),
        "suggested_next": list(manifest.suggested_next),
    }


def manifest_problems(manifest: BlockManifest) -> list[str]:
    """Check that a manifest is consistent with itself.

    Args:
        manifest: The block manifest.

    Returns:
        Descriptions of the problems: repeated port names on one side, or summary fields that are
        not parameters.
    """
    problems: list[str] = []
    for side, ports in (("input", manifest.ports.inputs), ("output", manifest.ports.outputs)):
        names = [port.name for port in ports]
        problems.extend(
            f"{manifest.ref}: {side} {name!r} is declared twice"
            for name in set(names)
            if names.count(name) > 1
        )
    fields = manifest.params_model.model_fields
    problems.extend(
        f"{manifest.ref}: summary field {name!r} is not a parameter"
        for name in manifest.summary_fields
        if name not in fields
    )
    return problems


class BlockCatalogue:
    """The blocks a canvas may use, in palette order, looked up by pinned reference.

    The catalogue checks on creation that every reference is unique, every manifest is consistent
    and every suggested block is in the catalogue, so a bad registry fails at import time.
    """

    def __init__(self, manifests: Iterable[BlockManifest]) -> None:
        """Build the catalogue.

        Args:
            manifests: Block manifests in palette order.

        Raises:
            ValueError: On a repeated reference, an inconsistent manifest or a suggestion of an
                unknown block type.
        """
        self._manifests = tuple(manifests)
        self._by_ref = {manifest.ref: manifest for manifest in self._manifests}
        problems = [problem for manifest in self._manifests for problem in manifest_problems(manifest)]
        if len(self._by_ref) != len(self._manifests):
            problems.append("a block reference is registered twice")
        types = {manifest.type for manifest in self._manifests}
        problems.extend(
            f"{manifest.ref}: suggests unknown block {name!r}"
            for manifest in self._manifests
            for name in manifest.suggested_next
            if name not in types
        )
        if problems:
            raise ValueError("; ".join(problems))

    def __iter__(self) -> Iterator[BlockManifest]:
        """Iterate over the manifests in palette order.

        Returns:
            An iterator over the manifests.
        """
        return iter(self._manifests)

    def __len__(self) -> int:
        """Count the registered blocks.

        Returns:
            The number of manifests.
        """
        return len(self._manifests)

    def get(self, ref: str) -> BlockManifest | None:
        """Find a block by pinned reference.

        Args:
            ref: ``type@version``.

        Returns:
            The manifest, or ``None`` when the block is not known.
        """
        return self._by_ref.get(ref)

    def port_catalog(self) -> Mapping[str, BlockPorts]:
        """Return the ports of every block, as pipeline validation takes them.

        Returns:
            Ports by pinned reference.
        """
        return {ref: manifest.ports for ref, manifest in self._by_ref.items()}

    def to_json(self) -> list[dict[str, Any]]:
        """Describe every block for the catalogue endpoint.

        Returns:
            One entry per block, in palette order.
        """
        return [manifest_json(manifest) for manifest in self._manifests]
