"""Test on a sample: run a workflow document, saved or not, on one item from the editor.

The editor may test an unsaved draft (screen spec ``workflow-editor.md`` §13, Q4): the server validates
the document as a save would, puts it in its canonical form with its hash, and queues a
``workflow.test`` activity with interactive priority. No workflow version is created. The activity runs
the ``workflow.run`` worker on that one item and leaves its result in the activity folder, where the
prediction results endpoints read it (``tasks/prediction_results.py`` accepts both kinds). A separate
kind keeps the tests out of the Predict page's list of runs.
"""

from typing import Any

from sqlalchemy.orm import Session

from vision_workflow_builder.activities.kinds import WORKFLOW_TEST_KIND
from vision_workflow_builder.activities.models import Activity, ActivityPriority
from vision_workflow_builder.activities.runner import ActivityRunner
from vision_workflow_builder.projects.errors import ProjectError, ProjectErrorCode
from vision_workflow_builder.projects.service import load_active_project
from vision_workflow_builder.projects.workflow_validation import WorkflowValidationService
from vision_workflow_builder.projects.workflow_versions import issue_params
from vision_workflow_builder.storage.blobs import BlobStore
from vision_workflow_builder.tasks.workflow_runs import checked_item_ids, prepare_document_run
from vision_workflow_builder.workflow.hashing import canonical_json
from vision_workflow_builder.workflow.registry import BlockRegistry
from vision_workflow_builder.workflow.serialization import load_workflow, workflow_hash, workflow_to_document


def checked_draft(
    session: Session, project_id: str, document: object, registry: BlockRegistry
) -> tuple[dict[str, Any], str]:
    """Validate a draft document as a save would and give its canonical form and hash.

    Args:
        session: Read session.
        project_id: Project the draft belongs to.
        document: Decoded workflow JSON document (older schema versions are migrated).
        registry: Block types and versions the workflow may use.

    Returns:
        The canonical document and its ``workflow_hash``.

    Raises:
        ProjectError: ``project_not_found``, or ``workflow_invalid`` with the issues in
            ``params["issues"]`` (a document that does not parse is one issue).
    """
    issues = WorkflowValidationService().validate(session, project_id, document, registry)
    if issues:
        raise ProjectError(
            ProjectErrorCode.WORKFLOW_INVALID,
            f"the workflow has {len(issues)} issue(s) and cannot be tested",
            {"issues": [issue_params(issue) for issue in issues]},
        )
    workflow = load_workflow(canonical_json(document))
    return workflow_to_document(workflow), workflow_hash(workflow)


def submit_workflow_test(
    runner: ActivityRunner,
    session: Session,
    blobs: BlobStore,
    registry: BlockRegistry,
    project_id: str,
    document: object,
    item_id: str,
    base_number: int | None = None,
) -> Activity:
    """Check the project, the draft and the item, then queue a ``workflow.test`` activity.

    Args:
        runner: Activity runner of the server.
        session: Read session.
        blobs: Blob store.
        registry: Block types and versions the workflow may use.
        project_id: Project the draft and the item belong to.
        document: The workflow document to test (it may differ from every saved version).
        item_id: The item to run it on.
        base_number: Saved version the draft started from, kept in the params for the Activity list.

    Returns:
        The waiting activity (queue ``cpu``, priority interactive); its params hold ``item_id``,
        ``item_count`` (1), ``workflow_hash`` and ``base_number``.

    Raises:
        ProjectError: ``project_not_found``, ``project_archived`` or ``workflow_invalid``.
        TaskError: ``validation_error`` when the item is not an item of the project.
        ModelError: ``model_not_found`` when a Detect node names an unknown model.
    """
    load_active_project(session, project_id)
    canonical, digest = checked_draft(session, project_id, document, registry)
    run_input = prepare_document_run(
        session, blobs, project_id, canonical, digest, checked_item_ids([item_id])
    )
    summary = {"item_id": item_id, "item_count": 1, "workflow_hash": digest, "base_number": base_number}
    return runner.submit(
        WORKFLOW_TEST_KIND,
        summary,
        project_id=project_id,
        priority=ActivityPriority.INTERACTIVE,
        large_input=run_input,
    )
