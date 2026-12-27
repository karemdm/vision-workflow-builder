"""Tests for vision_workflow_builder.models.service."""

import hashlib
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy.orm import Session
from tests.fixtures.models.onnx_builder import (
    classifier_model,
    detector_model,
    end_to_end_model,
    segmenter_model,
    zero_shot_model,
)

from vision_workflow_builder.core.errors import AppError
from vision_workflow_builder.models import service
from vision_workflow_builder.models.errors import ModelError
from vision_workflow_builder.models.service import (
    ModelImportSpec,
    ModelService,
    ModelView,
    import_model,
    model_nodes,
    resolve_model_file,
    run_models,
)
from vision_workflow_builder.projects.errors import ProjectError
from vision_workflow_builder.storage.blobs import BlobStore

ANCHORS = [(32, 32, 32, 16, 1, 0.9)]
NAMES = {"names": "{0: 'person', 1: 'car'}"}


def write_model(folder: Path, name: str = "yolo.onnx", **options: Any) -> Path:
    """Write a synthetic two-class detector.

    Args:
        folder: Target folder.
        name: File name.
        **options: Options of ``detector_model``.

    Returns:
        The file path.
    """
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / name
    path.write_bytes(detector_model(ANCHORS, 2, **options))
    return path


def writer(session: Session) -> Callable[[Callable[[Session], ModelView]], ModelView]:
    """Run write callables on a test session, as the database writer does.

    Args:
        session: Test session.

    Returns:
        The write function.
    """
    return lambda function: function(session)


def test_import_stores_the_file_and_its_facts(session: Session, tmp_path: Path) -> None:
    """The version is the SHA-256 of the file, which is stored as a blob; facts come from the file."""
    path = write_model(tmp_path / "src", metadata=NAMES)
    blobs = BlobStore(tmp_path / "blobs")
    view = import_model(blobs, writer(session), ModelImportSpec(path=str(path)))
    assert view.version == hashlib.sha256(path.read_bytes()).hexdigest()
    assert (view.name, view.task, view.format) == ("yolo", "detection", "onnx")
    assert (view.input_width, view.input_height, view.class_names) == (64, 64, ("person", "car"))
    assert view.head == "raw"
    assert view.size_bytes == path.stat().st_size and blobs.verify(view.version)
    assert ModelService().get(session, view.id) == view


def test_an_end_to_end_model_is_stored_and_given_to_the_worker(session: Session, tmp_path: Path) -> None:
    """The head kind read at import is stored with the model, read back and sent in the worker entry."""
    path = tmp_path / "e2e.onnx"
    path.write_bytes(end_to_end_model([(10, 10, 30, 30, 0.9, 1)], metadata=NAMES))
    blobs = BlobStore(tmp_path / "blobs")
    view = import_model(blobs, writer(session), ModelImportSpec(path=str(path)))
    assert view.head == "end_to_end" and ModelService().get(session, view.id).head == "end_to_end"
    document = {"nodes": [{"id": "d", "block": "detect@1", "params": {"model_id": view.id}}]}
    assert run_models(session, blobs, document)[1][view.id]["head"] == "end_to_end"


def test_same_file_twice_is_refused_with_the_existing_id(session: Session, tmp_path: Path) -> None:
    """A second import of identical bytes names the model that already has them."""
    blobs = BlobStore(tmp_path / "blobs")
    first = import_model(
        blobs, writer(session), ModelImportSpec(path=str(write_model(tmp_path, metadata=NAMES)))
    )
    copy = write_model(tmp_path / "other", "copy.onnx", metadata=NAMES)
    with pytest.raises(ModelError) as refused:
        import_model(blobs, writer(session), ModelImportSpec(path=str(copy), name="Copy"))
    assert (refused.value.code, refused.value.params) == ("model_already_imported", {"model_id": first.id})


def test_refused_model_or_name_stores_nothing(session: Session, tmp_path: Path) -> None:
    """Checks run before the blob is written."""
    blobs = BlobStore(tmp_path / "blobs")
    bad = tmp_path / "bad.onnx"
    bad.write_bytes(b"not an onnx model")
    with pytest.raises(ModelError) as invalid:
        import_model(blobs, writer(session), ModelImportSpec(path=str(bad)))
    assert invalid.value.code == "model_invalid"
    with pytest.raises(ProjectError):
        import_model(
            blobs, writer(session), ModelImportSpec(path=str(write_model(tmp_path, metadata=NAMES)), name=" ")
        )
    assert not any(path.is_file() for path in (tmp_path / "blobs").rglob("*"))


@pytest.mark.parametrize(
    ("raw", "code"),
    [
        ("relative/yolo.onnx", "validation_error"),
        ("{root}/missing.onnx", "validation_error"),
        ("{root}/model.txt", "validation_error"),
        ("{root}/../x/yolo.onnx", "path_unsafe"),
        ("{root}", "validation_error"),
    ],
)
def test_bad_paths_are_refused(tmp_path: Path, raw: str, code: str) -> None:
    """Relative, missing, non-ONNX, folder and traversal paths are refused with a code."""
    (tmp_path / "model.txt").write_text("x", encoding="utf-8")
    with pytest.raises(AppError) as refused:
        resolve_model_file(raw.format(root=tmp_path.as_posix()))
    assert refused.value.code == code


def test_roots_and_size_limit(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """A file outside the allowed roots and a file above the size limit are refused."""
    path = write_model(tmp_path / "models")
    assert resolve_model_file(str(path), [tmp_path / "models"]) == path.resolve()
    with pytest.raises(AppError) as outside:
        resolve_model_file(str(path), [tmp_path / "elsewhere"])
    assert outside.value.code == "path_unsafe"
    monkeypatch.setattr(service, "MAX_MODEL_BYTES", 10)
    with pytest.raises(ModelError, match="2 GiB"):
        resolve_model_file(str(path))


def test_symlink_leading_outside_the_roots_is_refused(tmp_path: Path) -> None:
    """The resolved path must stay inside the roots too."""
    target = write_model(tmp_path / "outside")
    link = tmp_path / "models" / "link.onnx"
    link.parent.mkdir()
    try:
        link.symlink_to(target)
    except OSError:
        pytest.skip("symbolic links are not allowed here")
    with pytest.raises(AppError) as refused:
        resolve_model_file(str(link), [tmp_path / "models"])
    assert refused.value.code == "path_unsafe"


def test_list_pages_and_unknown_model(session: Session, tmp_path: Path) -> None:
    """Models are listed with keyset paging; an unknown id is a coded error."""
    blobs = BlobStore(tmp_path / "blobs")
    for name, score in (("b", 0.9), ("a", 0.8), ("c", 0.7)):
        path = tmp_path / f"{name}.onnx"
        path.write_bytes(detector_model([(32, 32, 32, 16, 1, score)], 2, metadata=NAMES))
        import_model(blobs, writer(session), ModelImportSpec(path=str(path)))
    models = ModelService()
    first = models.list_models(session, sort="name", limit=2)
    assert [view.name for view in first.items] == ["a", "b"] and first.total == 3
    rest = models.list_models(session, sort="name", limit=2, cursor=first.next_cursor)
    assert [view.name for view in rest.items] == ["c"] and rest.next_cursor is None
    with pytest.raises(ModelError) as missing:
        models.get(session, "nope")
    assert missing.value.code == "model_not_found"


def test_run_models_resolves_model_nodes(session: Session, tmp_path: Path) -> None:
    """Each model node (Detect, Classify, Semantic segmentation, Zero-shot detect) gets its model version.

    The worker gets one entry per model, with its classes.
    """
    blobs = BlobStore(tmp_path / "blobs")
    view = import_model(
        blobs, writer(session), ModelImportSpec(path=str(write_model(tmp_path, metadata=NAMES)))
    )
    classifier_path = tmp_path / "classifier.onnx"
    classifier_path.write_bytes(classifier_model([0.2, 0.8], metadata=NAMES))
    classifier = import_model(blobs, writer(session), ModelImportSpec(path=str(classifier_path)))
    segmenter_path = tmp_path / "segmenter.onnx"
    segmenter_path.write_bytes(segmenter_model([[[0.0] * 4] * 4] * 2, metadata=NAMES))
    segmenter = import_model(blobs, writer(session), ModelImportSpec(path=str(segmenter_path)))
    zero_shot_path = tmp_path / "owl.onnx"
    zero_shot_path.write_bytes(zero_shot_model([[0.0]], [[0.5, 0.5, 0.2, 0.2]], vocabulary=["cat"]))
    zero_shot = import_model(blobs, writer(session), ModelImportSpec(path=str(zero_shot_path)))
    document = {
        "nodes": [
            {"id": "in", "block": "input@1"},
            {"id": "d1", "block": "detect@1", "params": {"model_id": view.id}},
            {"id": "d2", "block": "detect@1", "params": {"model_id": view.id}},
            {"id": "c1", "block": "classify@1", "params": {"model_id": classifier.id}},
            {"id": "s1", "block": "segment_semantic@1", "params": {"model_id": segmenter.id}},
            {"id": "z1", "block": "zero_shot_detect@1", "params": {"model_id": zero_shot.id}},
            {"id": "d3", "block": "detect@1", "params": {}},
            {"id": "x", "block": "other@1", "params": {"model_id": "ignored"}},
        ]
    }
    assert model_nodes(document) == {
        "d1": view.id,
        "d2": view.id,
        "c1": classifier.id,
        "s1": segmenter.id,
        "z1": zero_shot.id,
    }
    versions, models = run_models(session, blobs, document)
    assert versions == {
        "d1": view.version,
        "d2": view.version,
        "c1": classifier.version,
        "s1": segmenter.version,
        "z1": zero_shot.version,
    }
    assert models == {
        view.id: {
            "path": str(blobs.path_for(view.version)),
            "version": view.version,
            "input_width": 64,
            "input_height": 64,
            "class_count": 2,
            "class_names": ["person", "car"],
            "head": "raw",
            "task": "detection",
        },
        classifier.id: {
            "path": str(blobs.path_for(classifier.version)),
            "version": classifier.version,
            "input_width": 64,
            "input_height": 64,
            "class_count": 2,
            "class_names": ["person", "car"],
            "head": "class_scores",
            "task": "classification",
        },
        segmenter.id: {
            "path": str(blobs.path_for(segmenter.version)),
            "version": segmenter.version,
            "input_width": 64,
            "input_height": 64,
            "class_count": 2,
            "class_names": ["person", "car"],
            "head": "class_map",
            "task": "semantic_segmentation",
        },
        zero_shot.id: {
            "path": str(blobs.path_for(zero_shot.version)),
            "version": zero_shot.version,
            "input_width": 64,
            "input_height": 64,
            "class_count": 1,
            "class_names": ["cat"],
            "head": "text_queries",
            "task": "zero_shot_detection",
        },
    }
    with pytest.raises(ModelError) as unknown:
        run_models(
            session, blobs, {"nodes": [{"id": "d", "block": "detect@1", "params": {"model_id": "gone"}}]}
        )
    assert unknown.value.code == "model_not_found"
