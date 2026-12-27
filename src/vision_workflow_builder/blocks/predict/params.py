"""Parameters of the Predict block (docs/design/13-slice1-contracts.md §5.2).

``model_id`` may be empty in a saved draft. Running the implicit graph without a model is refused with
``predict_no_model``; a saved item graph runs without one, since the graph names its own models. The
graph is either implicit (Input, then Detect, Classify or Segment for the model's task, then Output) or a
saved item graph version (``number = None`` reads the latest at run time).
"""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field

MAX_MODEL_ID_LENGTH = 64
"""Longest model id accepted."""


class PredictParamsModel(BaseModel):
    """Base of the Predict parameter models: immutable, unknown fields refused."""

    model_config = ConfigDict(frozen=True, extra="forbid")


class ImplicitGraph(PredictParamsModel):
    """Run the model through the graph its task implies.

    Attributes:
        mode: ``"implicit"``.
    """

    mode: Literal["implicit"] = "implicit"


class VersionGraph(PredictParamsModel):
    """Run a saved item graph of the project.

    Attributes:
        mode: ``"version"``.
        number: Item graph version number, or ``None`` for the latest at run time.
    """

    mode: Literal["version"]
    number: Annotated[int, Field(ge=1)] | None = None


PredictGraph = Annotated[ImplicitGraph | VersionGraph, Field(discriminator="mode")]
"""Which item graph a run uses."""


class PredictParams(PredictParamsModel):
    """Parameters of a Predict node.

    Attributes:
        model_id: A model linked to the project; required to run the implicit graph, optional with a
            saved item graph (when picked, it must still be linked).
        graph: Implicit graph (default) or a saved item graph version.
        scope: Items predicted; ``all`` (every item reaching the block) in slice 1.
    """

    model_id: Annotated[str, Field(min_length=1, max_length=MAX_MODEL_ID_LENGTH)] | None = None
    graph: PredictGraph = ImplicitGraph()
    scope: Literal["all"] = "all"
