"""Request schema of the prediction endpoint."""

from typing import Annotated, Self

from pydantic import Field, model_validator

from vision_workflow_builder.tasks.predictions import ScopeKind
from vision_workflow_builder.tasks.workflow_runs import MAX_ITEMS_PER_RUN
from vision_workflow_builder.web.schemas import StrictModel


class PredictionScope(StrictModel):
    """The imported data a prediction runs over; the server resolves it to item ids.

    Attributes:
        kind: ``task`` (every item of a task), ``job`` (the items of one job) or ``items`` (picked items).
        task_id: Task, required for ``task``.
        job_id: Job, required for ``job``.
        item_ids: Item ids, required for ``items`` (at most 10,000, the limit of one run).
    """

    kind: ScopeKind
    task_id: str | None = None
    job_id: str | None = None
    item_ids: Annotated[list[str], Field(max_length=MAX_ITEMS_PER_RUN)] | None = None

    @model_validator(mode="after")
    def check_fields_of_kind(self) -> Self:
        """Require the field of the kind and refuse the fields of the other kinds.

        Returns:
            The scope.

        Raises:
            ValueError: When the fields do not match the kind.
        """
        given = {"task": self.task_id, "job": self.job_id, "items": self.item_ids}
        if given[self.kind] is None:
            raise ValueError(
                f"a {self.kind} scope needs {self.kind}_id"
                if self.kind != "items"
                else "an items scope needs item_ids"
            )
        if sum(value is not None for value in given.values()) != 1:
            raise ValueError("give only the field of the scope kind")
        return self


class PredictionRequest(StrictModel):
    """Body that starts a prediction (the priority is always normal).

    Attributes:
        scope: The imported data to run over.
        version_number: Saved workflow version to run; the latest when absent.
    """

    scope: PredictionScope
    version_number: Annotated[int, Field(ge=1, le=2**31 - 1)] | None = None
