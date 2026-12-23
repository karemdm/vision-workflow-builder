"""FastAPI dependencies that read shared objects from the application state."""

from fastapi import Request

from vision_workflow_builder.core.config import Settings
from vision_workflow_builder.web.broker import EventBroker


def get_settings(request: Request) -> Settings:
    """Return the settings the application was created with.

    Args:
        request: Current request.

    Returns:
        The settings.
    """
    settings: Settings = request.app.state.settings
    return settings


def get_broker(request: Request) -> EventBroker:
    """Return the event broker of the application.

    Args:
        request: Current request.

    Returns:
        The broker.
    """
    broker: EventBroker = request.app.state.events
    return broker
