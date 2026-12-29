"""The explicit list of canvas blocks and their services (docs/design/13-slice1-contracts.md §9).

Adding a block means adding its folder and one line here (two when it has a service); nothing is
discovered at run time. The web layer reaches blocks only through this module
(``tests/rules/test_layers.py``).
"""

from collections.abc import Callable
from pathlib import Path

from sqlalchemy.orm import Session

from vision_workflow_builder.activities.runner import ActivityRunner
from vision_workflow_builder.blocks.import_data.manifest import MANIFEST as IMPORT_DATA
from vision_workflow_builder.blocks.import_data.service import ImportBlockService
from vision_workflow_builder.blocks.predict.manifest import MANIFEST as PREDICT
from vision_workflow_builder.blocks.predict.service import (
    PredictService,
    ResolvedGraph,
    build_implicit_graph,
    linked_model,
)
from vision_workflow_builder.pipeline.contract import BlockCatalogue
from vision_workflow_builder.pipeline.launch import BlockService
from vision_workflow_builder.storage.blobs import BlobStore
from vision_workflow_builder.workflow.registry import BlockRegistry

PIPELINE_BLOCKS = BlockCatalogue((IMPORT_DATA, PREDICT))
"""Every canvas block, in palette order."""


def block_services(
    session_factory: Callable[[], Session], runner: ActivityRunner, blobs: BlobStore, activities_dir: Path
) -> dict[str, BlockService]:
    """Build the services of the blocks that can run, by block type.

    Args:
        session_factory: Opens read sessions.
        runner: Activity runner the services submit to.
        blobs: Blob store of the workspace.
        activities_dir: Parent folder of the activity folders.

    Returns:
        One service per runnable block type.
    """
    return {
        IMPORT_DATA.type: ImportBlockService(runner),
        PREDICT.type: PredictService(session_factory, runner, blobs, activities_dir),
    }


def predict_implicit_graph(
    session: Session, project_id: str, model_id: str, registry: BlockRegistry
) -> ResolvedGraph:
    """Build the implicit item graph the Predict block runs with a project model ("Edit as graph").

    Args:
        session: Read session.
        project_id: Owning project.
        model_id: A model linked to the project.
        registry: Item graph blocks the graph is validated against.

    Returns:
        The canonical graph, its hash and the dropped model classes.

    Raises:
        PredictError: ``predict_no_model`` for a model the project does not use, ``predict_needs_graph``
            for a zero-shot model, ``predict_no_class_match`` when no model class names a project class.
    """
    return build_implicit_graph(session, project_id, linked_model(session, project_id, model_id), registry)
