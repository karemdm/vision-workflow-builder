/**
 * The editor state of the read-only canvas (F8a): the shared graph history (`graph/state`) for the selection, and
 * edits that are all refused. The editing canvas (F8b) passes `readOnly: false` and wires the edits; the canvas views
 * only know the {@link CanvasEditor} shape.
 */
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useGraphHistory, type HistoryAction } from "../graph/state/useGraphHistory";
import type { CanvasEditor } from "../graph/react/GraphCanvas";
import type { GraphModel } from "../graph/types";

// A move that a read-only canvas refuses.
const REFUSED = (): boolean => false;

// An editing action that does nothing.
const NOTHING = (): void => undefined;

/**
 * Gives the canvas a selection that can change and edits that never happen.
 * @param graph - The graph the canvas opened.
 * @returns The editor of a read-only canvas.
 */
export function useReadOnlyEditor(graph: GraphModel): CanvasEditor {
  const { t } = useTranslation();
  const { selection, setSelection } = useGraphHistory<GraphModel, HistoryAction>({
    opened: graph,
    readOnly: true,
    texts: { readOnly: t("canvas.help.nodeHelp"), travelled: () => "" },
  });
  return useMemo(
    () => ({
      selection,
      setSelection,
      readOnly: true,
      move: REFUSED,
      connect: NOTHING,
      check: () => ({ ok: false }),
      deleteSelection: NOTHING,
      duplicateSelection: () => [],
      selectAll: NOTHING,
      tidy: NOTHING,
      tidyRuns: 0,
    }),
    [selection, setSelection],
  );
}
