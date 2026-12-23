"""Tests for vision_workflow_builder.storage.ids."""

from vision_workflow_builder.storage.ids import new_id


def test_ids_are_unique_hex_strings() -> None:
    """Each call returns a new 32-character hexadecimal string."""
    ids = {new_id() for _ in range(100)}
    assert len(ids) == 100
    assert all(len(value) == 32 and int(value, 16) >= 0 for value in ids)
