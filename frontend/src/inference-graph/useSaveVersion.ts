import type { RefObject } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { useSaveVersion as useSharedSaveVersion, type SaveTexts, type SaveVersion } from "../graph/state/useSaveVersion";
import { focusWorkArea, type DraftControls } from "./EditorDraft";
import { K } from "./nodeText";
import type { GraphEditor } from "./useGraphEditor";
import { workflowVersions } from "./workflowVersions";

/**
 * Saving a version from the workflow editor (screen spec §3.8 and §3.9): the shared save flow of `graph/state` with the
 * workflow versions adapter and the editor's own sentences.
 */

/**
 * The sentences of the workflow save flow.
 * @param t - The translation function.
 * @returns The texts.
 */
export function workflowSaveTexts(t: TFunction): SaveTexts {
  return {
    locked: t(`${K}.inspector.locked`),
    readOnly: t(`${K}.readOnly.announce`),
    noChanges: t(`${K}.toolbar.saveNoChanges`),
    fixFirst: (count) => t(`${K}.save.fixFirst`, { count }),
    saved: (number) => t(`${K}.save.done`, { number }),
    unchanged: (number) => t(`${K}.save.unchanged`, { number }),
    archived: t(`${K}.readOnly.archived`),
    network: t(`${K}.errors.network`),
    failed: t(`${K}.save.failed`),
  };
}

/** What {@link useSaveVersion} needs. */
export interface SaveVersionOptions {
  projectId: string;
  editor: GraphEditor;
  draft: DraftControls;
  /** Switches the editor to read-only when the server says the project is archived. */
  onArchived: () => void;
  /** The editor element, whose work area takes the focus when the saved version opens. */
  root: RefObject<HTMLElement | null>;
  /** The number of the open version. */
  number: number;
}

/**
 * Drives saving a workflow version: see the shared `useSaveVersion` of `graph/state`.
 * @param options - The project, the editor, its draft, what to do when the project is archived and the editor element.
 * @returns The save flow.
 */
export function useSaveVersion(options: SaveVersionOptions): SaveVersion {
  const { t } = useTranslation();
  return useSharedSaveVersion({ ...options, adapter: workflowVersions, texts: workflowSaveTexts(t), focusWork: focusWorkArea });
}
