"""Tests for vision_workflow_builder.workflow.hashing."""

import math

import pytest

from vision_workflow_builder.workflow.hashing import (
    canonical_json,
    canonical_json_bytes,
    hash_json,
    sha256_hex,
)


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


def test_canonical_json_bytes_are_utf8_whatever_the_platform_encoding() -> None:
    """The bytes to write are UTF-8, not the platform default such as cp1252 on Windows."""
    data = {"name": "ação"}
    assert canonical_json_bytes(data) == '{"name":"ação"}'.encode()
    assert canonical_json_bytes(data) != canonical_json(data).encode("cp1252")
    assert sha256_hex(canonical_json(data)) == hash_json(data)
