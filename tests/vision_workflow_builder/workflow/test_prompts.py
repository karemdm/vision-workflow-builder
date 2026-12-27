"""Tests for vision_workflow_builder.workflow.prompts."""

import pytest

from vision_workflow_builder.workflow.prompts import (
    clean_prompt,
    prompt_key,
    unknown_prompts,
    vocabulary_index,
)


@pytest.mark.parametrize(
    ("text", "cleaned", "key"),
    [("  Red \t car ", "Red car", "red car"), ("CAT", "CAT", "cat"), ("   ", "", "")],
)
def test_prompts_are_trimmed_collapsed_and_case_folded(text: str, cleaned: str, key: str) -> None:
    """Spaces are collapsed for display; the key also folds the case."""
    assert (clean_prompt(text), prompt_key(text)) == (cleaned, key)


def test_the_vocabulary_index_keeps_the_first_entry_of_a_key() -> None:
    """Two entries with the same key point to the first one."""
    assert vocabulary_index(["Cat", "dog", "cat "]) == {"cat": 0, "dog": 1}


def test_unknown_prompts_are_listed_in_the_block_order() -> None:
    """A prompt matches an entry whatever its case and spacing."""
    assert unknown_prompts(["horse", " DOG", "bird"], ["cat", "dog"]) == ["horse", "bird"]
    assert unknown_prompts([], []) == []
