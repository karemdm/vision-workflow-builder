"""Canonical JSON and SHA-256 hashing, the basis of content hashes and Merkle cache keys."""

import hashlib
import json
from typing import Any


def canonical_json(data: Any) -> str:  # noqa: ANN401 - any JSON-compatible value is accepted
    """Serialise a JSON-compatible value the same way on every platform.

    Keys are sorted, separators carry no spaces, non-ASCII characters are kept and NaN or infinite
    numbers are refused, so equal values always give equal text.

    Args:
        data: JSON-compatible value (dicts with string keys, lists, strings, numbers, booleans, None).

    Returns:
        The canonical JSON text.

    Raises:
        ValueError: If the value holds NaN or an infinite number.
        TypeError: If the value is not JSON-compatible.
    """
    return json.dumps(data, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False)


def sha256_hex(text: str) -> str:
    """Hash text encoded as UTF-8.

    Args:
        text: Text to hash.

    Returns:
        The SHA-256 digest as 64 lowercase hexadecimal characters.
    """
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def hash_json(data: Any) -> str:  # noqa: ANN401 - any JSON-compatible value is accepted
    """Hash the canonical JSON of a value.

    Args:
        data: JSON-compatible value.

    Returns:
        The SHA-256 digest of :func:`canonical_json`.
    """
    return sha256_hex(canonical_json(data))
