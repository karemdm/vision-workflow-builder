"""Immutable views of projects and class catalog entries returned by the services."""

from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from typing import Any

MAX_NAME_LENGTH = 200
MAX_DESCRIPTION_LENGTH = 2000
MAX_COLOR_LENGTH = 16
MAX_NOTE_LENGTH = 1000

Clock = Callable[[], datetime]


@dataclass(frozen=True)
class ProjectView:
    """A project as seen by callers."""

    id: str
    name: str
    description: str | None
    archived: bool
    created_at: datetime
    updated_at: datetime


@dataclass(frozen=True)
class ClassView:
    """A class of a project's catalog."""

    id: str
    project_id: str
    name: str
    color: str | None
    position: int
    archived: bool


@dataclass(frozen=True)
class ClassSpec:
    """Desired state of one catalog entry; a missing ``id`` creates a new class."""

    name: str
    color: str | None = None
    id: str | None = None


@dataclass(frozen=True)
class DocumentVersionView:
    """A saved version of a workflow or canvas document; ``document`` is ``None`` in list summaries."""

    id: str
    project_id: str
    number: int
    content_hash: str
    note: str | None
    created_at: datetime
    document: dict[str, Any] | None = None
