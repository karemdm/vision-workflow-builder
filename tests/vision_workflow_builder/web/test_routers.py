"""Tests for vision_workflow_builder.web.routers."""

import importlib
import pkgutil

from fastapi import APIRouter

from vision_workflow_builder.web import api, events
from vision_workflow_builder.web.routers import API_ROUTERS


def test_router_list_holds_every_api_module_once() -> None:
    """The list names the event stream and the router of every ``web/api`` module, each once."""
    modules = [
        importlib.import_module(f"{api.__name__}.{info.name}") for info in pkgutil.iter_modules(api.__path__)
    ]
    expected = {id(events.router)} | {
        id(module.router) for module in modules if isinstance(getattr(module, "router", None), APIRouter)
    }
    assert len(API_ROUTERS) == len({id(router) for router in API_ROUTERS})
    assert {id(router) for router in API_ROUTERS} == expected
