"""Tests for vision_workflow_builder.blocks.predict.errors."""

from vision_workflow_builder.blocks.predict.errors import PredictError, PredictErrorCode
from vision_workflow_builder.core.errors import status_for


def test_every_refusal_is_a_422_with_its_contract_code() -> None:
    """The codes are spelled as the contract writes them and answer 422 when an API raises them."""
    assert sorted(PredictErrorCode) == [
        "predict_needs_graph",
        "predict_no_class_match",
        "predict_no_model",
        "predict_too_many_items",
    ]
    assert {status_for(code) for code in PredictErrorCode} == {422}


def test_the_error_keeps_its_code_detail_and_params() -> None:
    """The error carries the code as text, the English detail and the params."""
    error = PredictError(PredictErrorCode.NO_MODEL, "pick a model", {"model_id": None})
    assert (error.code, error.detail) == ("predict_no_model", "pick a model")
    assert error.params == {"model_id": None}
