"""Tests for vision_workflow_builder.workflow.freezing."""

from types import MappingProxyType

from vision_workflow_builder.workflow.freezing import freeze, thaw


def test_freeze_makes_read_only_views_and_tuples_and_thaw_undoes_it() -> None:
    """Containers are replaced at every depth; thaw builds new plain containers."""
    source = {"a": [1, {"b": [2]}], "c": 3}
    frozen = freeze(source)
    assert isinstance(frozen, MappingProxyType) and isinstance(frozen["a"], tuple)
    assert isinstance(frozen["a"][1], MappingProxyType) and frozen["a"][1]["b"] == (2,)
    source["a"].append(9)
    assert frozen["a"] == (1, frozen["a"][1])
    plain = thaw(frozen)
    assert plain == {"a": [1, {"b": [2]}], "c": 3} and type(plain) is dict
    assert thaw(source)["a"] is not source["a"]
