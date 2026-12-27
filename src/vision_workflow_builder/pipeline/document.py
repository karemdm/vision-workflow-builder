"""The project canvas document: blocks pinned to ``type@version``, links between their ports.

Document shape (schema version 1, docs/design/13-slice1-contracts.md §8.1)::

    {
      "schema_version": 1,
      "nodes": [{"id": "import_1", "block": "import_data@1", "title": null,
                 "params": {...}, "ui": {"position": {"x": 0, "y": 0}}}],
      "edges": [{"id": "e1", "source": {"node": "import_1", "port": "items"},
                 "target": {"node": "predict_1", "port": "items"}, "binding": null}]
    }

The shape follows the workflow document (same node, edge and endpoint fields), without ``class_set``
and with a node ``title`` (``null`` lets the canvas number it: "Import 2") and an edge ``binding``
reserved for ``model`` links (always ``null`` in slice 1; ``"current"`` arrives in slice 2). Reading
a document checks only its shape; :mod:`vision_workflow_builder.pipeline.validation` checks the graph,
so a draft can hold problems and still be shown.
"""

from collections.abc import Mapping
from typing import Annotated, Any

from pydantic import BaseModel, ConfigDict, Field, JsonValue, ValidationError

from vision_workflow_builder.pipeline.issues import PipelineDocumentError, PipelineIssue, PipelineIssueCode
from vision_workflow_builder.workflow.hashing import hash_json

PIPELINE_SCHEMA_VERSION = 1
"""Schema version this code reads and writes."""

BLOCK_PATTERN = r"^[a-z][a-z0-9_]*@[1-9][0-9]*$"
"""A pinned block reference: lowercase type name, ``@``, positive version (``import_data@1``)."""

Identifier = Annotated[str, Field(min_length=1, max_length=200)]
JsonObject = dict[str, JsonValue]


class PipelineModel(BaseModel):
    """Base of the document models: immutable, unknown fields refused."""

    model_config = ConfigDict(frozen=True, extra="forbid")


class EdgeEnd(PipelineModel):
    """One end of a link.

    Attributes:
        node: Node id.
        port: Port name on that node.
    """

    node: Identifier
    port: Identifier


class PipelineEdge(PipelineModel):
    """A link from an output port of one block to an input port of another.

    Attributes:
        id: Edge id, unique in the document.
        source: Output end.
        target: Input end.
        binding: Reserved for ``model`` links bound to the current version of a block; always
            ``None`` in slice 1.
    """

    id: Identifier
    source: EdgeEnd
    target: EdgeEnd
    binding: None = None


class PipelineNode(PipelineModel):
    """A block placed on the canvas.

    Attributes:
        id: Node id, unique in the document.
        block: Pinned block reference ``type@version``.
        title: Name the user gave the block, or ``None`` for the numbered default.
        params: Saved parameters (checked against the block's parameter model by the block).
        ui: Canvas-only data (position...); never affects runs or fingerprints.
    """

    id: Identifier
    block: Annotated[str, Field(pattern=BLOCK_PATTERN, max_length=200)]
    title: Annotated[str, Field(min_length=1, max_length=200)] | None = None
    params: JsonObject = Field(default_factory=dict)
    ui: JsonObject = Field(default_factory=dict)

    @property
    def block_type(self) -> str:
        """Return the block type name.

        Returns:
            The part of ``block`` before ``@``.
        """
        return self.block.partition("@")[0]

    @property
    def block_version(self) -> int:
        """Return the pinned block version.

        Returns:
            The part of ``block`` after ``@``, as an integer.
        """
        return int(self.block.partition("@")[2])


class PipelineDocument(PipelineModel):
    """One canvas: its blocks and links in their saved order.

    Attributes:
        schema_version: Schema version of the document.
        nodes: Blocks in their saved order.
        edges: Links in their saved order.
    """

    schema_version: Annotated[int, Field(ge=1, le=PIPELINE_SCHEMA_VERSION, strict=True)]
    nodes: tuple[PipelineNode, ...] = ()
    edges: tuple[PipelineEdge, ...] = ()

    def node(self, node_id: str) -> PipelineNode | None:
        """Find a node by id.

        Args:
            node_id: Node id.

        Returns:
            The first node with that id, or ``None``.
        """
        return next((node for node in self.nodes if node.id == node_id), None)


def shape_issues(error: ValidationError) -> list[PipelineIssue]:
    """Turn a shape error into issues, one per problem, with the field path.

    Args:
        error: The pydantic error.

    Returns:
        One ``INVALID_DOCUMENT`` issue per problem (``field`` is unset for the whole document).
    """
    issues = []
    for item in error.errors():
        path = ".".join(str(part) for part in item["loc"])
        message = f"invalid pipeline document at {path or '(root)'}: {item['msg']}"
        issues.append(PipelineIssue(PipelineIssueCode.INVALID_DOCUMENT, message, field=path or None))
    return issues


def parse_document(data: Mapping[str, Any]) -> PipelineDocument:
    """Read a pipeline document from its decoded JSON.

    Args:
        data: Decoded JSON object.

    Returns:
        The document.

    Raises:
        PipelineDocumentError: ``SCHEMA_TOO_NEW`` for a document written by newer code, or one
            ``INVALID_DOCUMENT`` issue per shape problem.
    """
    version = data.get("schema_version")
    if isinstance(version, int) and not isinstance(version, bool) and version > PIPELINE_SCHEMA_VERSION:
        message = f"pipeline schema {version} is newer than {PIPELINE_SCHEMA_VERSION}; update the application"
        raise PipelineDocumentError(
            [PipelineIssue(PipelineIssueCode.SCHEMA_TOO_NEW, message, field="schema_version")]
        )
    try:
        return PipelineDocument.model_validate(dict(data))
    except ValidationError as error:
        raise PipelineDocumentError(shape_issues(error)) from error


def document_to_json(document: PipelineDocument) -> dict[str, Any]:
    """Convert a document to its JSON form, every field written.

    Args:
        document: The document.

    Returns:
        The decoded JSON object, ``schema_version`` included.
    """
    return document.model_dump(mode="json")


def document_hash(document: PipelineDocument) -> str:
    """Hash a document's canonical JSON, ``ui`` included (identifies a saved canvas version).

    Args:
        document: The document.

    Returns:
        The SHA-256 digest.
    """
    return hash_json(document_to_json(document))
