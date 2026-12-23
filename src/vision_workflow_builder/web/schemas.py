"""Pydantic base model and shared response schemas of the HTTP API."""

from typing import Any

from pydantic import BaseModel, ConfigDict


class StrictModel(BaseModel):
    """Base class of every request body: unknown fields are rejected."""

    model_config = ConfigDict(extra="forbid")


class ErrorResponse(StrictModel):
    """Error envelope returned for every failed request.

    Attributes:
        code: Stable machine-readable code.
        detail: Short English description.
        params: Values for the translated message.
    """

    code: str
    detail: str
    params: dict[str, Any] = {}


class HealthResponse(StrictModel):
    """Health check result.

    Attributes:
        status: Always ``ok`` when the server answers.
        workspace_cloud_sync: Cloud provider when the workspace is in a synced folder, else ``None``.
    """

    status: str
    workspace_cloud_sync: str | None


class VersionResponse(StrictModel):
    """Version information.

    Attributes:
        version: Application version.
        api: API version prefix.
    """

    version: str
    api: str
