"""The explicit list of canvas blocks (docs/design/13-slice1-contracts.md §9).

Adding a block means adding its folder and one line here; nothing is discovered at run time. The web
layer reaches blocks only through this module (``tests/rules/test_layers.py``).
"""

from vision_workflow_builder.blocks.import_data.manifest import MANIFEST as IMPORT_DATA
from vision_workflow_builder.blocks.predict.manifest import MANIFEST as PREDICT
from vision_workflow_builder.pipeline.contract import BlockCatalogue

PIPELINE_BLOCKS = BlockCatalogue((IMPORT_DATA, PREDICT))
"""Every canvas block, in palette order."""
