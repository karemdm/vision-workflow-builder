"""Tests for vision_workflow_builder.tasks.workflow_tests."""

from types import SimpleNamespace
from typing import Any

import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from tests.vision_workflow_builder.tasks.test_workflow_runs import FakeRunner, project

from vision_workflow_builder.activities.kinds import WORKFLOW_TEST_KIND
from vision_workflow_builder.activities.models import ActivityPriority
from vision_workflow_builder.projects.errors import ProjectError
from vision_workflow_builder.storage.workflow_tables import WorkflowVersion
from vision_workflow_builder.tasks.errors import TaskError
from vision_workflow_builder.tasks.workflow_tests import submit_workflow_test
from vision_workflow_builder.workflow.blocks import builtin_registry
from vision_workflow_builder.workflow.hashing import canonical_json
from vision_workflow_builder.workflow.serialization import load_workflow, workflow_hash, workflow_to_document

__all__ = ["project"]

DRAFT: dict[str, Any] = {
    "schema_version": 1,
    "nodes": [{"id": "in", "block": "input@1"}, {"id": "out", "block": "output@1"}],
    "edges": [
        {"id": "e1", "source": {"node": "in", "port": "image"}, "target": {"node": "out", "port": "image"}}
    ],
}


def submit(session: Session, project: SimpleNamespace, document: object, item_id: str) -> FakeRunner:
    """Submit a test through a recording runner.

    Args:
        session: Database session.
        project: The project fixture.
        document: Workflow document to test.
        item_id: Item to run it on.

    Returns:
        The runner, with the submission recorded.
    """
    runner = FakeRunner()
    submit_workflow_test(
        runner,  # type: ignore[arg-type]
        session,
        project.blobs,
        builtin_registry(),
        project.project_id,
        document,
        item_id,
        base_number=1,
    )
    return runner


def test_a_valid_draft_is_queued_on_one_item_without_saving_a_version(
    session: Session, project: SimpleNamespace
) -> None:
    """The canonical draft and its hash go to the worker, with interactive priority; no version is added."""
    runner = submit(session, project, DRAFT, project.ids[1])
    kind, params, project_id, priority, large_input = runner.calls[0]
    workflow = load_workflow(canonical_json(DRAFT))
    digest = workflow_hash(workflow)
    assert (kind, project_id, priority) == (
        WORKFLOW_TEST_KIND,
        project.project_id,
        ActivityPriority.INTERACTIVE,
    )
    assert params == {"item_id": project.ids[1], "item_count": 1, "workflow_hash": digest, "base_number": 1}
    assert large_input["workflow"] == workflow_to_document(workflow)
    assert large_input["workflow_hash"] == digest
    assert [entry["item_id"] for entry in large_input["items"]] == [project.ids[1]]
    versions = session.scalar(select(func.count()).select_from(WorkflowVersion))
    assert versions == 1


@pytest.mark.parametrize(
    "document",
    [{"schema_version": 1, "nodes": [{"id": "out", "block": "output@1"}], "edges": []}, {"nodes": "x"}],
)
def test_an_invalid_draft_is_refused_with_its_issues(
    session: Session, project: SimpleNamespace, document: object
) -> None:
    """A graph with issues, or a document that does not parse, answers ``workflow_invalid``."""
    with pytest.raises(ProjectError) as caught:
        submit(session, project, document, project.ids[0])
    assert caught.value.code == "workflow_invalid"
    assert caught.value.params["issues"]


def test_an_item_outside_the_project_is_refused(session: Session, project: SimpleNamespace) -> None:
    """The item must be one of the project's items."""
    with pytest.raises(TaskError) as caught:
        submit(session, project, DRAFT, "nope")
    assert caught.value.code == "validation_error"
