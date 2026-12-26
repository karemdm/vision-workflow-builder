"""Workflow templates: ready-made workflow documents the wizard and the editor offer as starting points."""

from vision_workflow_builder.workflow.templates.catalog import (
    SetupKind,
    SetupSlot,
    TemplateCatalog,
    TemplateEntry,
    WorkflowTemplate,
    load_templates,
)

__all__ = [
    "SetupKind",
    "SetupSlot",
    "TemplateCatalog",
    "TemplateEntry",
    "WorkflowTemplate",
    "load_templates",
]
