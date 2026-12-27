"""Response schemas of the run files endpoints (docs/design/13-slice1-contracts.md §7.1, B9)."""

from vision_workflow_builder.web.schemas import StrictModel


class DependentResponse(StrictModel):
    """A block run that read the output of another.

    Attributes:
        block_run_id: The reading run.
        block_id: Its canvas node, if any.
        kind: ``block`` or ``action``.
    """

    block_run_id: str
    block_id: str | None
    kind: str


class StorageResponse(StrictModel):
    """What a project's runs and data take on disk.

    Attributes:
        bytes_input: Size of the resolved-input files of every run.
        bytes_output: Size of the output files of every run.
        bytes_tmp: Size of the temporary files of every run.
        bytes_items: Size of the item blobs of the project's tasks.
    """

    bytes_input: int
    bytes_output: int
    bytes_tmp: int
    bytes_items: int
