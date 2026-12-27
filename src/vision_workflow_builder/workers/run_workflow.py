"""Worker ``workflow.run``: run a saved workflow over a list of images, item by item.

The server sends the canonical workflow document, its hash and the items (docs/design/07-block-execution.md);
the worker reloads the document with ``load_workflow``, refuses to run when the hash differs, validates
it, then plans and executes every item with ``workflow.executor.execute``. It never opens the database.
Adapted from the structure of ``import_data`` (same protocol, heartbeat and cancel file) and, for the
per-item idempotent results, from the checkpoint idea of karemdm/continuous-learning (Apache-2.0).

Parameters (``spec.json`` -> ``params``, plus the object in ``input.json`` of the activity folder when
``params`` names it in ``input_file``; the server puts the large ones there):

* ``workflow``: the workflow document (a JSON object) and ``workflow_hash``: its ``workflow_hash``.
* ``classes``: ``[{"id", "name"}]``, the project class catalog.
* ``model_versions``: model version per model-slot node id (enters the cache keys).
* ``models``: per model id ``{"path", "version", "input_width", "input_height", "class_count",
  "class_names", "head", "task"}``, the models the model block executors run
  (``models.service.run_models``).
* ``items``: ``[{"item_id", "content_hash", "path"}]``; ``path`` is the image file (a content-addressed blob).

Output, one file per item at ``<activity folder>/results/<item_id>.json`` written atomically::

    {"version": 1, "run_id", "item_id", "content_hash", "workflow_hash", "status": "done" | "failed",
     "seconds", "outputs": {node: {port: value}},   # outputs of the last nodes of the graph
     "files": {"json", "csv", "overlay"},           # Output block files (below), empty without one
     "trace": [{"node", "block", "status", "seconds", "skipped_by", "counts"}],
     "error": null | {"code", "message", "node"}}    # "node": the block that failed, null when none

When the workflow has an Output block (``workers/report_export.py``) three more files are written
before the result file, next to it: ``<item_id>.report.json`` (regions in original coordinates with
class names, RLE masks, inputs and nodes skipped by a gate), ``<item_id>.report.csv`` (one row per
region) and ``<item_id>.overlay.png`` (the full image with boxes, labels and masks).

Resume level: ``exact``. A run started again in the same folder skips every item whose file says
``done`` for the same workflow hash; failed items run again. The ``cancel`` file is polled between
items. Messages: ``progress``, one ``item`` message per item run (a JSON summary: id, status, seconds,
trace, error), then ``result`` (counts) and ``done``.
"""

import json
import os
import re
import sys
import time
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any, TextIO

from vision_workflow_builder.workers.blocks.classify import OnnxClassify
from vision_workflow_builder.workers.blocks.detect import OnnxDetect
from vision_workflow_builder.workers.blocks.model_runtime import ModelRuntime
from vision_workflow_builder.workers.blocks.segment_semantic import OnnxSegmentSemantic
from vision_workflow_builder.workers.blocks.zero_shot_detect import OnnxZeroShotDetect
from vision_workflow_builder.workers.emit import (
    Emitter,
    Heartbeat,
    activity_dir_from_argv,
    cancel_requested,
    read_params,
    read_spec,
)
from vision_workflow_builder.workers.oriented_image import oriented_size
from vision_workflow_builder.workers.report_export import export_report
from vision_workflow_builder.workers.results_index import append_entry, compact_index, entry_from_files
from vision_workflow_builder.workflow.blocks import builtin_registry
from vision_workflow_builder.workflow.blocks.classify import Classify
from vision_workflow_builder.workflow.blocks.detect import Detect
from vision_workflow_builder.workflow.blocks.segment_semantic import SegmentSemantic
from vision_workflow_builder.workflow.blocks.zero_shot_detect import ZeroShotDetect
from vision_workflow_builder.workflow.classes import ClassCatalog, ProjectClass
from vision_workflow_builder.workflow.errors import WorkflowError
from vision_workflow_builder.workflow.executor import ExecutionResult, Outputs, execute
from vision_workflow_builder.workflow.graph import Workflow
from vision_workflow_builder.workflow.ports import ImageRef, ImageValue, PortKind, PortValueBase
from vision_workflow_builder.workflow.registry import BlockRegistry
from vision_workflow_builder.workflow.serialization import load_workflow, workflow_hash
from vision_workflow_builder.workflow.validation import ensure_valid

RESULTS_DIR = "results"
RESULT_VERSION = 1
STATUS_DONE = "done"
STATUS_FAILED = "failed"
ITEM_ID = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
HEARTBEAT_SECONDS = 1.0


class RunInputError(Exception):
    """The worker input cannot be used; the message is reported as the activity error."""

    def __init__(self, code: str, message: str) -> None:
        """Create the error.

        Args:
            code: Stable code, for example ``workflow_hash_mismatch``.
            message: Plain-language explanation.
        """
        super().__init__(message)
        self.code = code


def build_registry(runtime: ModelRuntime | None = None) -> BlockRegistry:
    """Build the registry of block types the worker can run.

    Args:
        runtime: Models, images and class sets the model block executors need; empty by default.

    Returns:
        The built-in blocks, each model block replaced by its executor (design 07): Detect, Classify,
        Semantic segmentation and Zero-shot detect run with ONNX Runtime.
    """
    replaced = {Detect.spec.ref, Classify.spec.ref, SegmentSemantic.spec.ref, ZeroShotDetect.spec.ref}
    registry = BlockRegistry(block for block in builtin_registry() if block.spec.ref not in replaced)
    registry.register(OnnxDetect(runtime))
    registry.register(OnnxClassify(runtime))
    registry.register(OnnxSegmentSemantic(runtime))
    registry.register(OnnxZeroShotDetect(runtime))
    return registry


def worker_registry(params: Mapping[str, Any], workflow: Workflow) -> BlockRegistry:
    """Build the production registry for one run.

    Args:
        params: Worker parameters.
        workflow: The loaded workflow.

    Returns:
        The registry with executors that know the run's models and images.

    Raises:
        RunInputError: When the model entries are malformed.
    """
    try:
        return build_registry(ModelRuntime.from_params(params, workflow))
    except ValueError as error:
        raise RunInputError("bad_input", str(error)) from error


def read_run_params(activity_dir: Path, spec: dict[str, Any]) -> dict[str, Any]:
    """Read the parameters of the run, including the large input file of the activity folder.

    Args:
        activity_dir: Activity folder.
        spec: The decoded ``spec.json``.

    Returns:
        The parameters.

    Raises:
        RunInputError: When the input file is missing, unreadable or malformed.
    """
    try:
        return read_params(activity_dir, spec)
    except (OSError, ValueError) as error:
        raise RunInputError("bad_input", f"cannot read the run input: {error}") from error


def load_run_workflow(params: Mapping[str, Any]) -> Workflow:
    """Load the workflow of the input and check its hash.

    Args:
        params: Worker parameters.

    Returns:
        The workflow.

    Raises:
        RunInputError: When the document is missing or invalid, or its hash is not ``workflow_hash``.
    """
    document, expected = params.get("workflow"), params.get("workflow_hash")
    if not isinstance(document, dict) or not isinstance(expected, str):
        raise RunInputError("bad_input", "the input needs a workflow document and its hash")
    try:
        workflow = load_workflow(json.dumps(document))
    except WorkflowError as error:
        raise RunInputError("invalid_workflow", error.message) from error
    if workflow_hash(workflow) != expected:
        raise RunInputError(
            "workflow_hash_mismatch", "the workflow differs from the one the server validated"
        )
    return workflow


def load_catalog(params: Mapping[str, Any]) -> ClassCatalog:
    """Build the class catalog of the input.

    Args:
        params: Worker parameters.

    Returns:
        The catalog.

    Raises:
        RunInputError: When the classes are malformed.
    """
    try:
        return ClassCatalog(ProjectClass(id=entry["id"], name=entry["name"]) for entry in params["classes"])
    except (KeyError, TypeError, ValueError, WorkflowError) as error:
        raise RunInputError("bad_input", f"invalid class list: {error}") from error


def load_items(params: Mapping[str, Any]) -> list[dict[str, str]]:
    """Check the item list of the input.

    Args:
        params: Worker parameters.

    Returns:
        The items, each with ``item_id``, ``content_hash`` and ``path``.

    Raises:
        RunInputError: When an item is malformed or an id is repeated.
    """
    items = params.get("items")
    if not isinstance(items, list) or not items:
        raise RunInputError("bad_input", "the input has no items")
    seen: set[str] = set()
    for entry in items:
        fields = ("item_id", "content_hash", "path")
        if not isinstance(entry, dict) or not all(isinstance(entry.get(name), str) for name in fields):
            raise RunInputError("bad_input", "an item needs item_id, content_hash and path")
        if not ITEM_ID.match(entry["item_id"]) or entry["item_id"] in seen:
            raise RunInputError("bad_input", f"item id {entry['item_id']!r} is not valid or is repeated")
        seen.add(entry["item_id"])
    return [{name: entry[name] for name in ("item_id", "content_hash", "path")} for entry in items]


def source_nodes(workflow: Workflow, registry: BlockRegistry, catalog: ClassCatalog) -> dict[str, list[str]]:
    """Find the input blocks of a workflow and the image ports each supplies.

    Args:
        workflow: The workflow.
        registry: Known block types.
        catalog: Project class catalog.

    Returns:
        Image output port names per input node id.

    Raises:
        RunInputError: When an input block has a port that is not an image.
        WorkflowValidationError: When the workflow is invalid.
    """
    analysis = ensure_valid(workflow, registry, catalog)
    sources: dict[str, list[str]] = {}
    for node_id in analysis.order:
        spec = analysis.blocks[node_id].spec
        if spec.is_source:
            if any(port.kind is not PortKind.IMAGE for port in spec.outputs):
                raise RunInputError("unsupported_input", f"input block {spec.ref} supplies more than images")
            sources[node_id] = [port.name for port in spec.outputs]
    return sources


def source_values(item: Mapping[str, str], sources: Mapping[str, Sequence[str]]) -> dict[str, Outputs]:
    """Build the values of the input blocks for one item.

    Args:
        item: The item.
        sources: Image port names per input node id.

    Returns:
        Output values per input node id.

    Raises:
        OSError: When the image file cannot be opened.
    """
    width, height = oriented_size(item["path"])
    value = ImageValue(image=ImageRef(content_hash=item["content_hash"], width=width, height=height))
    return {node_id: {port: value for port in ports} for node_id, ports in sources.items()}


def value_counts(value: PortValueBase) -> dict[str, int]:
    """Count the entries of the list-like fields of a port value.

    Args:
        value: The value.

    Returns:
        Length per field that holds a tuple (tiles, detections, rows...).
    """
    counts: dict[str, int] = {}
    for name in type(value).model_fields:
        field = getattr(value, name)
        if isinstance(field, tuple):
            counts[name] = len(field)
    return counts


def trace_of(result: ExecutionResult) -> list[dict[str, Any]]:
    """Describe what happened to every node of one item.

    Args:
        result: Execution result.

    Returns:
        One entry per node: block, status, seconds, gate that skipped it and output counts.
    """
    entries: list[dict[str, Any]] = []
    for entry in result.trace:
        outputs = result.outputs[entry.node_id]
        entries.append(
            {
                "node": entry.node_id,
                "block": str(result.plan.node(entry.node_id).block),
                "status": str(entry.status),
                "seconds": round(entry.seconds, 6),
                "skipped_by": entry.skipped_by,
                "counts": {port: value_counts(value) for port, value in outputs.items()},
            }
        )
    return entries


def final_outputs(workflow: Workflow, result: ExecutionResult) -> dict[str, dict[str, Any]]:
    """Return the outputs of the last nodes of the graph (those no edge reads from).

    Args:
        workflow: The workflow.
        result: Execution result.

    Returns:
        JSON values per node id and port.
    """
    used = {edge.source.node for edge in workflow.edges}
    return {
        node_id: {port: value.model_dump(mode="json") for port, value in ports.items()}
        for node_id, ports in result.outputs.items()
        if node_id not in used
    }


def result_path(activity_dir: Path, item_id: str) -> Path:
    """Return the file that holds the result of one item.

    Args:
        activity_dir: Activity folder.
        item_id: Item id.

    Returns:
        ``<activity folder>/results/<item id>.json``.
    """
    return activity_dir / RESULTS_DIR / f"{item_id}.json"


def write_item_result(activity_dir: Path, document: dict[str, Any]) -> None:
    """Write the result of one item atomically, replacing an older one.

    Args:
        activity_dir: Activity folder.
        document: Result document with an ``item_id``.
    """
    target = result_path(activity_dir, document["item_id"])
    target.parent.mkdir(parents=True, exist_ok=True)
    temporary = target.with_suffix(".json.tmp")
    temporary.write_text(json.dumps(document), encoding="utf-8")
    os.replace(temporary, target)


def is_finished(activity_dir: Path, item_id: str, digest: str) -> bool:
    """Tell whether an item already has a ``done`` result for this workflow.

    Args:
        activity_dir: Activity folder.
        item_id: Item id.
        digest: Hash of the workflow being run.

    Returns:
        ``True`` when the result file exists, is readable and says done for the same workflow.
    """
    try:
        stored = json.loads(result_path(activity_dir, item_id).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return False
    return bool(
        isinstance(stored, dict)
        and stored.get("status") == STATUS_DONE
        and stored.get("workflow_hash") == digest
        and stored.get("version") == RESULT_VERSION
    )


def read_finished(activity_dir: Path, item_id: str) -> dict[str, Any]:
    """Read the stored result document of an item.

    Args:
        activity_dir: Activity folder.
        item_id: Item id.

    Returns:
        The decoded document (the caller checked that it exists with :func:`is_finished`).
    """
    document: dict[str, Any] = json.loads(result_path(activity_dir, item_id).read_text(encoding="utf-8"))
    return document


def compact_run_index(activity_dir: Path, items: Sequence[Mapping[str, str]], digest: str) -> None:
    """Rewrite ``results/index.jsonl`` for the items that keep their result before a run (re)starts.

    Args:
        activity_dir: Activity folder.
        items: Items of the run, in order.
        digest: Hash of the workflow being run.
    """
    results_dir = activity_dir / RESULTS_DIR
    compact_index(
        results_dir,
        [item["item_id"] for item in items],
        lambda item_id: is_finished(activity_dir, item_id, digest),
        lambda item_id: entry_from_files(results_dir, read_finished(activity_dir, item_id)),
    )


def run_item(
    activity_dir: Path,
    run_id: str,
    digest: str,
    workflow: Workflow,
    registry: BlockRegistry,
    catalog: ClassCatalog,
    sources: Mapping[str, Sequence[str]],
    item: Mapping[str, str],
    model_versions: Mapping[str, str],
) -> dict[str, Any]:
    """Run the workflow on one item and build its result document.

    A block that fails, or an image that cannot be read, gives a ``failed`` document instead of
    stopping the run.

    Args:
        activity_dir: Activity folder (the Output block writes its files in ``results/``).
        run_id: Activity id.
        digest: Hash of the workflow.
        workflow: The workflow.
        registry: Known block types.
        catalog: Project class catalog.
        sources: Image port names per input node id.
        item: The item.
        model_versions: Model version per model-slot node id.

    Returns:
        The result document.
    """
    document: dict[str, Any] = {
        "version": RESULT_VERSION,
        "run_id": run_id,
        "item_id": item["item_id"],
        "content_hash": item["content_hash"],
        "workflow_hash": digest,
        "status": STATUS_DONE,
        "seconds": 0.0,
        "outputs": {},
        "files": {},
        "trace": [],
        "error": None,
    }
    started = time.perf_counter()
    try:
        result = execute(
            workflow, registry, catalog, source_values(item, sources), model_versions=model_versions
        )
        document["outputs"] = final_outputs(workflow, result)
        document["trace"] = trace_of(result)
        document["files"] = export_report(activity_dir / RESULTS_DIR, item, result, catalog)
    except WorkflowError as error:
        document["status"], document["error"] = (
            STATUS_FAILED,
            {"code": str(error.code), "message": error.message, "node": error.node_id},
        )
    except OSError as error:
        document["status"], document["error"] = (
            STATUS_FAILED,
            {"code": "unreadable_image", "message": str(error)[:200], "node": None},
        )
    document["seconds"] = round(time.perf_counter() - started, 6)
    return document


def run_items(
    activity_dir: Path,
    emitter: Emitter,
    params: Mapping[str, Any],
    workflow: Workflow,
    registry: BlockRegistry,
) -> dict[str, Any] | None:
    """Run every item that has no ``done`` result yet.

    Args:
        activity_dir: Activity folder (cancel file and results).
        emitter: Protocol output.
        params: Worker parameters.
        workflow: The loaded workflow.
        registry: Known block types.

    Returns:
        The counts for the ``result`` message, or ``None`` when a cancel stopped the run.

    Raises:
        RunInputError: When the input is not usable.
        WorkflowValidationError: When the workflow is invalid.
    """
    catalog, items = load_catalog(params), load_items(params)
    sources = source_nodes(workflow, registry, catalog)
    versions = {str(key): str(value) for key, value in (params.get("model_versions") or {}).items()}
    digest, run_id = workflow_hash(workflow), emitter.activity_id
    counts = {"items": len(items), "done": 0, "failed": 0, "resumed": 0}
    compact_run_index(activity_dir, items, digest)
    for position, item in enumerate(items):
        if cancel_requested(activity_dir):
            return None
        if is_finished(activity_dir, item["item_id"], digest):
            counts["resumed"] += 1
            counts["done"] += 1
        else:
            document = run_item(
                activity_dir, run_id, digest, workflow, registry, catalog, sources, item, versions
            )
            write_item_result(activity_dir, document)
            append_entry(activity_dir / RESULTS_DIR, entry_from_files(activity_dir / RESULTS_DIR, document))
            counts[document["status"]] += 1
            summary = {key: document[key] for key in ("item_id", "status", "seconds", "trace", "error")}
            emitter.item(summary)
        emitter.progress((position + 1) / len(items), f"Item {position + 1} of {len(items)}")
    return counts


def run(activity_dir: Path, stream: TextIO | None = None, registry: BlockRegistry | None = None) -> int:
    """Run the workflow described by ``spec.json``.

    Args:
        activity_dir: Activity folder holding ``spec.json``.
        stream: Output stream; defaults to standard output.
        registry: Block types the worker can run; ``build_registry()`` by default.

    Returns:
        The exit code: 0 when done or cancelled, 1 after a reported error.
    """
    spec = read_spec(activity_dir)
    emitter = Emitter(spec["activity"], stream)
    emitter.hello(worker="workflow.run")
    with Heartbeat(emitter, interval=HEARTBEAT_SECONDS):
        try:
            params = read_run_params(activity_dir, spec)
            workflow = load_run_workflow(params)
            counts = run_items(
                activity_dir,
                emitter,
                params,
                workflow,
                worker_registry(params, workflow) if registry is None else registry,
            )
        except (RunInputError, WorkflowError) as error:
            message = error.message if isinstance(error, WorkflowError) else str(error)
            emitter.error(message, code=str(error.code))
            return 1
        if counts is None:
            emitter.log("Cancelled; finished items keep their results")
            return 0
        emitter.result({"results": RESULTS_DIR, "workflow_hash": workflow_hash(workflow), **counts})
        emitter.done()
    return 0


def main(argv: Sequence[str] | None = None) -> int:
    """Run the worker from the command line.

    Args:
        argv: Command-line arguments; the last one is the activity folder.

    Returns:
        The exit code.
    """
    return run(activity_dir_from_argv(argv))


if __name__ == "__main__":
    sys.exit(main())
