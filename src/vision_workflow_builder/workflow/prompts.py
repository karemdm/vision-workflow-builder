"""Text prompts of the Zero-shot detect block: how a prompt is cleaned and matched to a model's vocabulary.

A prompt is matched to a vocabulary entry of the model (the prompts whose text embeddings the export baked
into the graph) by its ``prompt_key``: spaces trimmed and collapsed, case folded, so ``"Red  Car"`` finds
``"red car"``. ``clean_prompt`` is adapted from ``clean_text`` in karemdm/activelabel (Apache-2.0),
``curation/text_search/search.py``.
"""

import re
from collections.abc import Sequence

MAX_PROMPT_LENGTH = 200
"""Most characters of a prompt (the longest class name a model may have)."""
SPACES = re.compile(r"\s+")


def clean_prompt(text: str) -> str:
    """Return a prompt as it is shown and matched: spaces trimmed and collapsed.

    Args:
        text: What the person typed.

    Returns:
        The cleaned text (empty when there is nothing in it).
    """
    return SPACES.sub(" ", text).strip()


def prompt_key(text: str) -> str:
    """Return the key that matches a prompt to a vocabulary entry.

    Args:
        text: A prompt or a vocabulary entry.

    Returns:
        The cleaned, case-folded text.
    """
    return clean_prompt(text).casefold()


def vocabulary_index(vocabulary: Sequence[str]) -> dict[str, int]:
    """Index a model's vocabulary by prompt key.

    Args:
        vocabulary: The model's prompts in index order.

    Returns:
        The index of each key; when two entries share a key, the first one.
    """
    index: dict[str, int] = {}
    for position, entry in enumerate(vocabulary):
        index.setdefault(prompt_key(entry), position)
    return index


def unknown_prompts(prompts: Sequence[str], vocabulary: Sequence[str]) -> list[str]:
    """List the prompts a model's vocabulary does not hold.

    Args:
        prompts: The block's prompts.
        vocabulary: The model's prompts.

    Returns:
        The missing prompts, in the block's order.
    """
    known = vocabulary_index(vocabulary)
    return [prompt for prompt in prompts if prompt_key(prompt) not in known]
