/**
 * The canvas editor with its local draft (screen spec §7.1): unsaved edits are kept in the browser under
 * `vwb.pipelineDraft.<pid>` by the shared draft hooks of `graph/state` and the canvas versions adapter, and a draft
 * of an earlier visit is offered back; a save clears it (`canvas/save/useCanvasSave.ts`). Adapted from `inference-graph/EditorDraft.tsx`
 * (`useDraftedEditor`).
 */
import { useTranslation } from "react-i18next";
import type { VersionedDraft } from "../graph/state/draftStorage";
import { useDraftOffer, useVersionedDraft } from "../graph/state/useVersionedDraft";
import type { PipelineBlockType, PipelineDocument } from "../pipeline/pipelineApi";
import { pipelineVersions } from "../pipeline/pipelineVersions";
import { useCanvasEditor, type CanvasEditing } from "./useCanvasEditor";

/** The local draft's part of the canvas screen. */
export interface CanvasDraft {
  /** The draft of an earlier visit that waits for Restore or Discard, or null. */
  offer: VersionedDraft<PipelineDocument> | null;
  restore: () => void;
  discard: () => void;
  /** Removes the draft after a successful save. */
  clear: () => void;
  /** The version the edits started from: the open version, or the base of a restored draft. */
  startedFrom: () => number | null;
  /** Whether the canvas has edits that no saved version holds. */
  dirty: boolean;
  /** Whether those edits could be lost: the last write of the draft failed. */
  atRisk: boolean;
}

/** What {@link useCanvasDraft} needs. */
export interface CanvasDraftOptions {
  projectId: string;
  /** The open version, or null when the project has no canvas version yet. */
  base: number | null;
  /** The document as it opened (kept the same object while the editor lives). */
  opened: PipelineDocument;
  catalogue: readonly PipelineBlockType[];
  readOnly: boolean;
  /** Runs after blocks or links were removed (the Undo notice). */
  onRemoved?: (message: string) => void;
}

/**
 * Gives the canvas editor and its local draft. While a draft of an earlier visit waits for an answer the editor is
 * locked, so no edit is made that the draft would not keep.
 * @param options - The project, the open version and document, the catalogue and the read-only state.
 * @returns The editor and the draft controls.
 */
export function useCanvasDraft({ projectId, base, opened, catalogue, readOnly, onRemoved }: CanvasDraftOptions): { editing: CanvasEditing; draft: CanvasDraft } {
  const { t } = useTranslation();
  const offer = useDraftOffer({ adapter: pipelineVersions, projectId, base, opened, editable: !readOnly });
  const editing = useCanvasEditor({ opened, catalogue, readOnly, lock: offer.draft === null ? undefined : t("canvas.draft.locked"), onRemoved });
  const local = useVersionedDraft({ adapter: pipelineVersions, projectId, base, opened, document: editing.document, editable: !readOnly, offer, onRestore: editing.restore });
  const { restore, discard, clear, startedFrom, dirty, atRisk } = local;
  return { editing, draft: { offer: offer.draft, restore, discard, clear, startedFrom, dirty, atRisk } };
}
