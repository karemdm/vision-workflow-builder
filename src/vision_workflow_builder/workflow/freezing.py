"""Deep freezing of JSON-like values, so a value cannot change after it was hashed or cached.

Objects become read-only :class:`types.MappingProxyType` views over private dicts and arrays become
tuples. :func:`thaw` is the inverse: it builds fresh plain dicts and lists, so serialisation and
migrators never see (or edit) the frozen originals.
"""

from collections.abc import Mapping
from types import MappingProxyType
from typing import Any


def freeze(value: Any) -> Any:  # noqa: ANN401 - any JSON-like value is accepted
    """Recursively turn mappings into read-only views and lists into tuples.

    Args:
        value: JSON-like value (mappings, lists, tuples, scalars). It is copied, never kept.

    Returns:
        The frozen value; scalars are returned as they are.
    """
    if isinstance(value, Mapping):
        return MappingProxyType({key: freeze(item) for key, item in value.items()})
    if isinstance(value, list | tuple):
        return tuple(freeze(item) for item in value)
    return value


def thaw(value: Any) -> Any:  # noqa: ANN401 - any JSON-like value is accepted
    """Recursively turn mappings into new dicts and tuples or lists into new lists.

    Args:
        value: JSON-like value, frozen or not.

    Returns:
        A deep copy made of plain dicts and lists that shares no container with ``value``.
    """
    if isinstance(value, Mapping):
        return {key: thaw(item) for key, item in value.items()}
    if isinstance(value, list | tuple):
        return [thaw(item) for item in value]
    return value
