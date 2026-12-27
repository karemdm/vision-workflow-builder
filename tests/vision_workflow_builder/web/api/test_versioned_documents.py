"""Tests for vision_workflow_builder.web.api.versioned_documents.

The handlers are exercised through the workflow and canvas routers (``test_workflow_versions.py``,
``test_pipeline_versions.py``); this file checks the routes the builder declares.
"""

from fastapi.routing import APIRoute
from pydantic import BaseModel

from vision_workflow_builder.projects.pipeline_versions import PipelineVersionService
from vision_workflow_builder.web.api.versioned_documents import (
    VersionedDocumentRoutes,
    versioned_document_router,
)


class DraftCheck(BaseModel):
    """Response model of the test validate route.

    Attributes:
        valid: Whether the draft is valid.
    """

    valid: bool


def test_router_declares_the_five_routes_with_latest_before_a_number() -> None:
    """Save, list, latest, one version and validate, under the prefix, with the kind's validate model."""
    routes = VersionedDocumentRoutes(
        PipelineVersionService({}), lambda *_: (None, False), lambda *_: DraftCheck(valid=True)
    )
    router = versioned_document_router("/api/v1/projects/{project_id}/sketch", "sketch", routes, DraftCheck)
    declared = [route for route in router.routes if isinstance(route, APIRoute)]
    prefix = "/api/v1/projects/{project_id}/sketch"
    assert [(route.path, sorted(route.methods)) for route in declared] == [
        (f"{prefix}/versions", ["POST"]),
        (f"{prefix}/versions", ["GET"]),
        (f"{prefix}/versions/latest", ["GET"]),
        (f"{prefix}/versions/{{number}}", ["GET"]),
        (f"{prefix}/validate", ["POST"]),
    ]
    assert declared[0].status_code == 201 and declared[-1].response_model is DraftCheck
    assert all(route.tags == ["sketch"] for route in declared)
