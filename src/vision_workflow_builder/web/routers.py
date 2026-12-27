"""The API routers the application mounts, in order (docs/design/13-slice1-contracts.md §9).

A pull request that adds an API router adds one entry here instead of editing ``create_app``. The
frontend catch-all (``static.router``) is not listed: ``create_app`` mounts it last, after any extra
routers, so it never shadows an API route.
"""

from fastapi import APIRouter

from vision_workflow_builder.web import events
from vision_workflow_builder.web.api import (
    actions,
    activities,
    block_run_files,
    blocks,
    imports,
    items,
    models,
    pipeline_blocks,
    pipeline_runs,
    pipeline_state,
    pipeline_versions,
    prediction_results,
    predictions,
    project_models,
    projects,
    system,
    tasks,
    trash,
    workflow_templates,
    workflow_tests,
    workflow_versions,
)

API_ROUTERS: tuple[APIRouter, ...] = (
    system.router,
    events.router,
    activities.router,
    projects.router,
    tasks.router,
    imports.router,
    items.router,
    workflow_versions.router,
    pipeline_versions.router,
    workflow_tests.router,
    predictions.router,
    prediction_results.router,
    blocks.router,
    pipeline_blocks.router,
    workflow_templates.router,
    models.router,
    project_models.router,
    actions.router,
    pipeline_state.router,
    trash.router,
    block_run_files.router,
    pipeline_runs.router,
)
"""Every API router, in mounting order."""
