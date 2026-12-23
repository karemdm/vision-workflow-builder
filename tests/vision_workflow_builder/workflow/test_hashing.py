"""Tests for vision_workflow_builder.workflow.hashing."""

import math

import pytest

from vision_workflow_builder.workflow.hashing import canonical_json, hash_json, sha256_hex


def test_canonical_json_sorts_keys_without_spaces() -> None:
    """Key order and whitespace never change the text; non-ASCII stays readable."""
    assert canonical_json({"b": 1, "a": [1.5, None, "é"]}) == '{"a":[1.5,null,"é"],"b":1}'
    assert hash_json({"x": 1, "y": 2}) == hash_json({"y": 2, "x": 1})


def test_canonical_json_refuses_nan() -> None:
    """NaN has no canonical form."""
    with pytest.raises(ValueError, match="Out of range"):
        canonical_json({"value": math.nan})


def test_sha256_hex_golden() -> None:
    """The digest of an empty string is the well-known SHA-256 value."""
    assert sha256_hex("") == "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
