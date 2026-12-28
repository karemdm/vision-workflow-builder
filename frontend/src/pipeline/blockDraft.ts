/**
 * A block screen's parameter form edits the canvas draft (13-slice1-contracts §5.1): the form's parameters go into the
 * node of the canvas's own local draft (`vwb.pipelineDraft.<pid>`, the one the canvas restores), and the screen's run
 * button (Import, Run block) saves that draft as a canvas version before it runs the block, through the canvas's run
 * actions. Nothing is saved on the server per keystroke. A draft of another canvas version, or one without this block,
 * is never overwritten: the edits then stay on this screen until the run saves them. Used by the Import and Predict
 * blocks.
 */
import { useState } from "react";
import { readDraft, removeDraft, sameDocument, writeDraft } from "../graph/state/draftStorage";
import type { PipelineDocument, PipelineVersion } from "./pipelineApi";
import { isPipelineDocument, pipelineVersions } from "./pipelineVersions";
import type { RunCanvas } from "./useRunActions";
import { browserStorage, type BrowserStorage } from "../storage/browserStorage";

/** The document the tab edits, and whether its edits may be written to the canvas draft. */
export interface OpenedDocument {
  document: PipelineDocument;
  writable: boolean;
}

/**
 * Opens the document the tab edits: the canvas draft when it starts from this version and holds the block, else the
 * saved version (writable only when there is no draft at all).
 * @param storage - Where the canvas draft is kept.
 * @param projectId - The project.
 * @param version - The latest saved canvas.
 * @param blockId - The block.
 * @returns The document.
 */
export function openDocument(storage: BrowserStorage, projectId: string, version: PipelineVersion, blockId: string): OpenedDocument {
  const draft = readDraft(storage, pipelineVersions.draftKey(projectId), isPipelineDocument);
  if (draft === null) {
    return { document: version.document, writable: true };
  }
  const usable = draft.base === version.number && draft.document.nodes.some((node) => node.id === blockId);
  return usable ? { document: draft.document, writable: true } : { document: version.document, writable: false };
}

/**
 * Reads the parameters of a node.
 * @param document - The canvas document.
 * @param blockId - The node.
 * @returns Its parameters, or none when the document lacks it.
 */
export function nodeParams(document: PipelineDocument, blockId: string): Record<string, unknown> {
  return document.nodes.find((node) => node.id === blockId)?.params ?? {};
}

/**
 * Gives a copy of a document with new parameters on one node.
 * @param document - The canvas document.
 * @param blockId - The node.
 * @param params - Its next parameters.
 * @returns The new document.
 */
export function withParams(document: PipelineDocument, blockId: string, params: Record<string, unknown>): PipelineDocument {
  return { ...document, nodes: document.nodes.map((node) => (node.id === blockId ? { ...node, params } : node)) };
}

/** What {@link useBlockDraft} gives. */
export interface BlockDraft {
  /** The block's parameters as edited. */
  params: Record<string, unknown>;
  /** Whether the edited canvas differs from the saved version. */
  dirty: boolean;
  /** Sets the block's parameters and writes them to the canvas draft. */
  setParams: (params: Record<string, unknown>) => void;
  /** The canvas as the run actions take it: the run saves it first when it is dirty. */
  canvas: RunCanvas;
}

/**
 * Keeps the parameters of a block in the canvas draft. Mount it again (a `key`) when the saved version changes.
 * @param projectId - The project.
 * @param version - The latest saved canvas.
 * @param blockId - The block.
 * @param storage - Where the canvas draft is kept; the browser's by default.
 * @returns The parameters, the setter and the canvas of a run.
 */
export function useBlockDraft(projectId: string, version: PipelineVersion, blockId: string, storage: BrowserStorage = browserStorage()): BlockDraft {
  const [opened, setOpened] = useState(() => openDocument(storage, projectId, version, blockId));
  const key = pipelineVersions.draftKey(projectId);
  const { document, writable } = opened;
  const dirty = !sameDocument(document, version.document);
  const setParams = (params: Record<string, unknown>): void => {
    const next = withParams(document, blockId, params);
    setOpened({ document: next, writable });
    if (!writable) {
      return;
    }
    if (sameDocument(next, version.document)) {
      removeDraft(storage, key);
    } else {
      writeDraft(storage, key, { base: version.number, savedAt: new Date().toISOString(), document: next });
    }
  };
  const clear = (): void => {
    if (writable) {
      removeDraft(storage, key);
    }
  };
  return {
    params: nodeParams(document, blockId),
    dirty,
    setParams,
    canvas: { document, dirty, base: version.number, startedFrom: () => version.number, clear },
  };
}
