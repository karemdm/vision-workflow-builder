"""Identifier generation for rows created by the application."""

import uuid


def new_id() -> str:
    """Create a random, URL-safe identifier.

    Returns:
        A 32-character lowercase hexadecimal string.
    """
    return uuid.uuid4().hex
