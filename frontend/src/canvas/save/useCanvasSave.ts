/**
 * Saving the canvas (screen spec §7.1, workflow editor spec §3.8 and §3.9): the shared save flow of `graph/state` with
 * the canvas versions adapter and the canvas's own words ("canvas v12"), plus the leave guard of the local draft.
 * Saving checks the graph only: run warnings (an unlinked input, an empty parameter) never stop a save. Adapted from
 * the workflow editor's `inference-graph/useSaveVersion.ts` and `inference-graph/EditorDraft.tsx`.
 */
import type { RefObject } from "react";
import type { TFunction } from "i18next";
import { useIsMutating } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { REGION_ATTRIBUTE } from "../../graph/react/editorKeys";
import { useSaveVersion, type SaveTexts, type SaveVersion } from "../../graph/state/useSaveVersion";
import { useEditorLeaveGuard, type EditorLeaveGuard } from "../../graph/state/useVersionedDraft";
import type { PipelineDocument } from "../../pipeline/pipelineApi";
import { pipelineVersions } from "../../pipeline/pipelineVersions";
import type { SaveDialogTexts } from "../../inference-graph/SaveDialogs";
import type { CanvasDraft } from "../useCanvasDraft";

/** Attribute of the canvas Save button, which takes the focus after a save when there is no canvas to focus. */
export const SAVE_ATTRIBUTE = "data-canvas-save";

/**
 * The sentences of the canvas save flow.
 * @param t - The translation function.
 * @returns The texts.
 */
export function canvasSaveTexts(t: TFunction): SaveTexts {
  return {
    locked: t("canvas.draft.locked"),
    readOnly: t("canvas.edit.announce.readOnly"),
    noChanges: t("canvas.save.noChanges"),
    fixFirst: (count) => t("canvas.save.fixFirst", { count }),
    saved: (number) => t("canvas.save.done", { number }),
    unchanged: (number) => t("canvas.save.unchanged", { number }),
    archived: t("canvas.save.archived"),
    network: t("canvas.save.network"),
    failed: t("canvas.save.failed"),
  };
}

/**
 * The words of the canvas save and conflict dialogs.
 * @param t - The translation function.
 * @returns The texts.
 */
export function canvasDialogTexts(t: TFunction): SaveDialogTexts {
  return {
    title: (number) => t("canvas.save.title", { number }),
    body: t("canvas.save.body"),
    note: t("canvas.save.note"),
    noteCount: (count, max) => t("canvas.save.noteCount", { count, max }),
    saving: t("canvas.save.saving"),
    save: t("canvas.save.button"),
    conflictTitle: (latest) => t("canvas.conflict.title", { latest }),
    conflictBody: (latest, next) => t("canvas.conflict.body", { latest, next }),
    openLatest: (latest) => t("canvas.conflict.openLatest", { latest }),
    saveAnyway: (next) => t("canvas.conflict.saveAnyway", { next }),
  };
}

/**
 * Moves the focus to the canvas after a save opened the new version, or to the Save button in the list view and on
 * an empty canvas.
 * @param root - The canvas screen.
 */
export function focusCanvasWork(root: HTMLElement | null): void {
  const canvas = root?.querySelector<HTMLElement>(`[${REGION_ATTRIBUTE}='canvas']`);
  (canvas ?? root?.querySelector<HTMLElement>(`[${SAVE_ATTRIBUTE}]`))?.focus();
}

/** What {@link useCanvasSave} needs. */
export interface CanvasSaveOptions {
  projectId: string;
  /** The document being edited, and how the editor refuses and announces. */
  editor: { document: PipelineDocument; locked: boolean; readOnly: boolean; announce: (message: string) => void };
  draft: CanvasDraft;
  /** Switches the canvas to read-only when the server says the project is archived. */
  onArchived: () => void;
  /** The canvas screen, whose focused field is committed before a save. */
  root: RefObject<HTMLElement | null>;
  /** The open version, or null when the project has no canvas version yet. */
  base: number | null;
}

/**
 * Drives saving the canvas: Save (or Ctrl/⌘+S) checks the graph, then opens the save dialog; a save clears the local
 * draft and opens the saved canvas; a 409 offers to save on top of the newest canvas. While there are unsaved edits,
 * leaving the canvas asks first; a reload asks only when the edits could be lost or a save is in flight.
 * @param options - The project, the editor, its draft, the archived switch, the screen and the open version.
 * @returns The save flow and the leave guard.
 */
export function useCanvasSave(options: CanvasSaveOptions): { save: SaveVersion; guard: EditorLeaveGuard } {
  const { projectId, editor, draft, onArchived, root, base } = options;
  const { t } = useTranslation();
  const saving = useIsMutating({ mutationKey: pipelineVersions.saveKey(projectId) }) > 0;
  const guard = useEditorLeaveGuard(draft.dirty, draft.atRisk || saving);
  const save = useSaveVersion<PipelineDocument>({
    adapter: pipelineVersions,
    texts: canvasSaveTexts(t),
    projectId,
    editor,
    draft,
    onArchived,
    root,
    focusWork: focusCanvasWork,
    // The first save of a project makes canvas v1; until then no version is open.
    number: base ?? 0,
  });
  return { save, guard };
}
