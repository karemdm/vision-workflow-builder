/**
 * The document "Edit as graph" hands to the Prediction steps tab (stage-predict.md §0, Q4; issue 308): the implicit
 * graph of the picked model, passed in the navigation state and opened on top of the latest item graph as an unsaved
 * draft, already changed. Pure functions; the state is untrusted, so a value of another shape is ignored.
 */
import { isRecord } from "../../../graph/state/draftStorage";
import type { WorkflowDocument } from "../../../inference-graph/workflowApi";
import { isWorkflowDocument } from "../../../inference-graph/workflowDraft";

/** The navigation state of "Edit as graph". */
export interface StepsSeedState {
  /** The document to open as the draft of the item graph. */
  seed: WorkflowDocument;
}

/** The document an unsaved first item graph starts from when it is seeded: no step yet. */
export const EMPTY_DOCUMENT: WorkflowDocument = { schema_version: 1, nodes: [], edges: [] };

/**
 * Builds the navigation state that opens a document as the item graph draft.
 * @param document - The document.
 * @returns The state.
 */
export function seedState(document: WorkflowDocument): StepsSeedState {
  return { seed: document };
}

/**
 * Reads the seeded document of a navigation state.
 * @param state - The location state.
 * @returns The document, or null when the state holds none.
 */
export function readSeed(state: unknown): WorkflowDocument | null {
  return isRecord(state) && isWorkflowDocument(state.seed) ? state.seed : null;
}
