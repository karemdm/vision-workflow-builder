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


def canonical_json_bytes(data: Any) -> bytes:  # noqa: ANN401 - any JSON-compatible value is accepted
    """Serialise like :func:`canonical_json` and encode as UTF-8.

    Anything that writes canonical JSON to a file or a socket must use these bytes (or pass
    ``encoding="utf-8"``): the text keeps non-ASCII characters, so the platform default encoding
    (for example cp1252 on Windows) would corrupt it or fail.

    Args:
        data: JSON-compatible value.

    Returns:
        The canonical JSON text as UTF-8 bytes.
    """
    return canonical_json(data).encode("utf-8")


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
    return hashlib.sha256(canonical_json_bytes(data)).hexdigest()
