"""Tests for vision_workflow_builder.blocks.predict.params."""

from typing import Any

import pytest
from pydantic import ValidationError

from vision_workflow_builder.blocks.predict.params import ImplicitGraph, PredictParams, VersionGraph


def test_defaults_have_no_model_and_the_implicit_graph() -> None:
    """A new Predict node has no model yet, the implicit graph and every item."""
    assert PredictParams().model_dump(mode="json") == {
        "model_id": None,
        "graph": {"mode": "implicit"},
        "scope": "all",
    }


@pytest.mark.parametrize(
    ("graph", "expected"),
    [
        ({"mode": "implicit"}, ImplicitGraph()),
        ({"mode": "version", "number": 3}, VersionGraph(mode="version", number=3)),
        ({"mode": "version"}, VersionGraph(mode="version", number=None)),
    ],
)
def test_graph_chooses_by_mode(graph: dict[str, Any], expected: object) -> None:
    """``graph.mode`` picks the implicit graph or a saved version (``None`` = latest at run time)."""
    assert PredictParams.model_validate({"model_id": "m_1", "graph": graph}).graph == expected


@pytest.mark.parametrize(
    "data",
    [
        {"model_id": ""},
        {"graph": {"mode": "version", "number": 0}},
        {"graph": {"mode": "pinned"}},
        {"scope": "chosen"},
        {"pre_annotate": True},
    ],
)
def test_bad_params_are_refused(data: dict[str, Any]) -> None:
    """Empty ids, unknown variants, scopes beyond slice 1 and unknown fields are refused."""
    with pytest.raises(ValidationError):
        PredictParams.model_validate(data)
