"""Tests for vision_workflow_builder.web.api.models."""

from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from tests.fixtures.models.onnx_builder import detector_model

from vision_workflow_builder.web.api.models import get_model_roots

BASE = "/api/v1/models"
NAMES = {"names": "{0: 'person', 1: 'car'}"}


def write_model(folder: Path, name: str, score: float = 0.9, **options: Any) -> Path:
    """Write a synthetic detector (the score makes each file distinct).

    Args:
        folder: Folder for the file.
        name: File name.
        score: Score of its single anchor.
        **options: Options of ``detector_model``.

    Returns:
        The file path.
    """
    path = folder / name
    path.write_bytes(detector_model([(32, 32, 8, 8, 1, score)], 2, **options))
    return path


def test_import_list_and_read(client: TestClient, tmp_path: Path) -> None:
    """An import answers 201 with the model facts; the model is listed in pages and can be read."""
    first = client.post(BASE + "/import", json={"path": str(write_model(tmp_path, "a.onnx", metadata=NAMES))})
    assert first.status_code == 201
    model = first.json()
    assert model["name"] == "a" and model["task"] == "detection" and model["format"] == "onnx"
    assert (model["input_width"], model["input_height"]) == (64, 64)
    assert model["class_names"] == ["person", "car"] and len(model["version"]) == 64
    assert model["head"] == "raw"
    second = client.post(
        BASE + "/import",
        json={"path": str(write_model(tmp_path, "b.onnx", 0.8)), "name": "Second", "class_names": ["x", "y"]},
    )
    assert second.status_code == 201 and second.json()["class_names"] == ["x", "y"]
    page = client.get(BASE, params={"limit": 1, "sort": "name", "order": "asc"}).json()
    assert [item["name"] for item in page["items"]] == ["Second"] and page["total"] == 2
    rest = client.get(
        BASE, params={"limit": 1, "sort": "name", "order": "asc", "cursor": page["next_cursor"]}
    )
    assert [item["name"] for item in rest.json()["items"]] == ["a"] and rest.json()["next_cursor"] is None
    assert [item["name"] for item in client.get(BASE).json()["items"]] == ["Second", "a"]
    assert client.get(f"{BASE}/{model['id']}").json() == model


def test_list_searches_names_ignoring_case_and_accents(client: TestClient, tmp_path: Path) -> None:
    """``q`` keeps the models whose name contains it, pages with a cursor and counts only the matches."""
    for index, name in enumerate(["Câmera frontal", "camera traseira", "100%_final", "Other"]):
        body = {
            "path": str(write_model(tmp_path, f"m{index}.onnx", 0.5 + index / 10, metadata=NAMES)),
            "name": name,
        }
        assert client.post(BASE + "/import", json=body).status_code == 201

    def names(**params: Any) -> list[str]:
        """List the names of one page."""
        return [item["name"] for item in client.get(BASE, params={"sort": "name", **params}).json()["items"]]

    assert names(q="CAMERA", order="asc") == ["Câmera frontal", "camera traseira"]
    assert names(q="  âmer ", order="asc") == ["Câmera frontal", "camera traseira"]
    assert names(q="0%_f") == ["100%_final"] and names(q="%") == ["100%_final"] and names(q="zzz") == []
    assert len(names(q="")) == 4 and len(names(q="   ")) == 4
    page = client.get(BASE, params={"q": "camera", "limit": 1, "sort": "name", "order": "asc"}).json()
    assert page["total"] == 2 and page["next_cursor"] is not None
    rest = client.get(
        BASE,
        params={"q": "camera", "limit": 1, "sort": "name", "order": "asc"} | {"cursor": page["next_cursor"]},
    )
    assert [item["name"] for item in rest.json()["items"]] == ["camera traseira"]
    assert client.get(BASE, params={"q": "x" * 101}).status_code == 422


def test_duplicate_and_unknown_models_use_the_envelope(client: TestClient, tmp_path: Path) -> None:
    """The same file twice is 409 with the existing id; an unknown id is 404."""
    path = write_model(tmp_path, "a.onnx", metadata=NAMES)
    model = client.post(BASE + "/import", json={"path": str(path)}).json()
    again = client.post(BASE + "/import", json={"path": str(path), "name": "copy"})
    assert again.status_code == 409
    assert again.json()["code"] == "model_already_imported" and again.json()["params"] == {
        "model_id": model["id"]
    }
    missing = client.get(f"{BASE}/nope")
    assert missing.status_code == 404 and missing.json()["code"] == "model_not_found"


@pytest.mark.parametrize(
    ("options", "body", "code"),
    [
        ({"metadata": {"task": "segment", **NAMES}}, {}, "model_task_unsupported"),
        ({}, {}, "model_classes_missing"),
        ({"metadata": NAMES}, {"class_names": ["a", "b"]}, "model_classes_conflict"),
        ({"input_dims": None}, {"class_names": ["a", "b"]}, "model_invalid"),
    ],
)
def test_refused_models_answer_422_with_a_code(
    client: TestClient, tmp_path: Path, options: dict[str, Any], body: dict[str, Any], code: str
) -> None:
    """Every refusal of the inspection is a 422 with its own code, and nothing is listed."""
    response = client.post(
        BASE + "/import", json={"path": str(write_model(tmp_path, "m.onnx", **options)), **body}
    )
    assert response.status_code == 422 and response.json()["code"] == code
    assert client.get(BASE).json()["total"] == 0


def test_garbage_file_and_bad_query_are_refused(client: TestClient, tmp_path: Path) -> None:
    """A file that is not ONNX is ``model_invalid``; an unknown sort is a request validation error."""
    garbage = tmp_path / "x.onnx"
    garbage.write_bytes(b"\xff" * 16)
    response = client.post(BASE + "/import", json={"path": str(garbage)})
    assert response.status_code == 422 and response.json()["code"] == "model_invalid"
    assert client.get(BASE, params={"sort": "size"}).status_code == 422


def test_roots_dependency_allows_any_file() -> None:
    """The server is local: no root restriction by default."""
    assert get_model_roots() == ()
