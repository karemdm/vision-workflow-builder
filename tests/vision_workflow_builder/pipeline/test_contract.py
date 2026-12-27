"""Tests for vision_workflow_builder.pipeline.contract."""

from dataclasses import replace

import pytest
from pydantic import BaseModel

from vision_workflow_builder.pipeline.contract import (
    BlockCatalogue,
    BlockI18n,
    BlockManifest,
    PipelineBlockCategory,
    manifest_json,
    manifest_problems,
)
from vision_workflow_builder.pipeline.ports import BlockPorts, PipelinePort, PipelinePortKind

Kind = PipelinePortKind


class RelayParams(BaseModel):
    """Parameters of the test block.

    Attributes:
        limit: Largest number of items passed on.
    """

    limit: int = 10


RELAY = BlockManifest(
    type="relay",
    version=2,
    category=PipelineBlockCategory.CURATION,
    ports=BlockPorts(
        inputs=(PipelinePort("items", Kind.ITEMS), PipelinePort("model", Kind.MODEL, required=False)),
        outputs=(PipelinePort("items", Kind.ITEMS),),
    ),
    params_model=RelayParams,
    i18n=BlockI18n(name="relay.name", description="relay.description"),
    summary_fields=("limit",),
    suggested_next=("relay",),
)
"""A consistent test block that suggests itself."""


def test_categories_follow_the_palette() -> None:
    """The palette groups of the block catalogue (10 §3.1)."""
    assert [str(category) for category in PipelineBlockCategory] == [
        "data",
        "curation",
        "labeling",
        "inference",
        "datasets",
        "models",
    ]


def test_manifest_ref_schema_and_defaults() -> None:
    """A manifest pins ``type@version`` and derives schema and defaults from its parameter model."""
    assert RELAY.ref == "relay@2"
    assert RELAY.params_schema() == RelayParams.model_json_schema()
    assert RELAY.default_params() == {"limit": 10}


def test_catalogue_entry_has_the_contract_shape() -> None:
    """The entry lists ports with ``many`` and ``required`` and leaves out a missing run label."""
    assert manifest_json(RELAY) == {
        "type": "relay",
        "version": 2,
        "category": "curation",
        "ports": {
            "inputs": [
                {"name": "items", "kind": "items", "many": True, "required": True},
                {"name": "model", "kind": "model", "many": False, "required": False},
            ],
            "outputs": [{"name": "items", "kind": "items", "many": True, "required": True}],
        },
        "params_schema": RelayParams.model_json_schema(),
        "i18n": {"name": "relay.name", "description": "relay.description"},
        "human": False,
        "summary_fields": ["limit"],
        "suggested_next": ["relay"],
    }


def test_catalogue_entry_keeps_a_run_label() -> None:
    """A block that renames "Run block" sends its run label key."""
    labelled = replace(RELAY, i18n=BlockI18n("relay.name", "relay.description", run_label="relay.run"))
    assert manifest_json(labelled)["i18n"]["run_label"] == "relay.run"


@pytest.mark.parametrize(
    ("manifest", "problem"),
    [
        (RELAY, None),
        (
            replace(
                RELAY, ports=BlockPorts(inputs=(PipelinePort("a", Kind.ITEMS), PipelinePort("a", Kind.MODEL)))
            ),
            "relay@2: input 'a' is declared twice",
        ),
        (
            replace(RELAY, ports=BlockPorts(outputs=(PipelinePort("b", Kind.ITEMS),) * 2)),
            "relay@2: output 'b' is declared twice",
        ),
        (replace(RELAY, summary_fields=("speed",)), "relay@2: summary field 'speed' is not a parameter"),
    ],
)
def test_manifest_problems(manifest: BlockManifest, problem: str | None) -> None:
    """Repeated port names on one side and summary fields that are not parameters are reported."""
    assert manifest_problems(manifest) == ([] if problem is None else [problem])


def test_catalogue_looks_blocks_up_in_order() -> None:
    """The catalogue iterates in palette order, finds blocks by reference and lists their ports."""
    other = replace(RELAY, version=3)
    catalogue = BlockCatalogue((RELAY, other))
    assert list(catalogue) == [RELAY, other]
    assert len(catalogue) == 2
    assert catalogue.get("relay@3") is other
    assert catalogue.get("relay@9") is None
    assert catalogue.port_catalog() == {"relay@2": RELAY.ports, "relay@3": other.ports}
    assert catalogue.to_json() == [manifest_json(RELAY), manifest_json(other)]


@pytest.mark.parametrize(
    ("manifests", "message"),
    [
        ((RELAY, RELAY), "a block reference is registered twice"),
        ((replace(RELAY, suggested_next=("annotate",)),), "relay@2: suggests unknown block 'annotate'"),
        ((replace(RELAY, summary_fields=("speed",)),), "relay@2: summary field 'speed' is not a parameter"),
    ],
)
def test_catalogue_refuses_a_bad_registry(manifests: tuple[BlockManifest, ...], message: str) -> None:
    """Repeated references, unknown suggestions and inconsistent manifests fail on creation."""
    with pytest.raises(ValueError, match=message):
        BlockCatalogue(manifests)
