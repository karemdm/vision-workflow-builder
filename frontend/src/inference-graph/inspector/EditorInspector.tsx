import { useCallback, useState, type KeyboardEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Dialog } from "../../common/ui/Dialog";
import { focusWorkArea } from "../EditorDraft";
import { REGION_ATTRIBUTE, focusBlock } from "../../graph/react/editorKeys";
import type { GraphEditor } from "../useGraphEditor";
import type { BlockType, WorkflowVersion } from "../workflowApi";
import { Inspector, InspectorContent, inspectorLabel } from "./Inspector";
import { useLiveIssues } from "./useInspectorData";

/** The open state of the inspector and the focus requests of Enter on a block. */
export interface InspectorPanel {
  /** Whether the inspector shows: closed with ✕, it opens again when the selection changes. */
  open: boolean;
  close: () => void;
  /** The block whose first field takes the focus next, if any. */
  focusNode: string | undefined;
  onFocused: () => void;
  /** Opens the inspector again for a block (a tap on the block that is already selected, on tablets). */
  reopen: (id: string) => void;
  /** Handles Enter on a focused block of the canvas: selects it, opens the inspector and focuses its first field. */
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
}

/**
 * A key of the selection, equal for equal selections.
 * @param editor - The graph editor.
 * @returns The key.
 */
function selectionKey(editor: GraphEditor): string {
  const { nodes, edges } = editor.selection;
  return `${[...nodes].sort().join(",")}|${[...edges].sort().join(",")}`;
}

/**
 * The open state of the inspector (screen spec §6.1.1): ✕ closes it for the current selection only, and Enter on a
 * block opens it with the focus on the block's first field.
 * @param editor - The graph editor.
 * @returns The open state and its handlers.
 */
export function useInspectorPanel(editor: GraphEditor): InspectorPanel {
  const key = selectionKey(editor);
  const [closed, setClosed] = useState<{ key: string; closed: boolean }>({ key, closed: false });
  const [focusNode, setFocusNode] = useState<string | undefined>(undefined);
  if (closed.key !== key) {
    setClosed({ key, closed: false });
  }
  const onFocused = useCallback(() => setFocusNode(undefined), []);
  const onKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    const target = event.target as HTMLElement;
    const id = target.classList.contains("react-flow__node") ? target.dataset.id : undefined;
    if (event.key !== "Enter" || event.defaultPrevented || id === undefined) {
      return;
    }
    event.preventDefault();
    editor.setSelection({ nodes: new Set([id]), edges: new Set() });
    setClosed({ key: `${id}|`, closed: false });
    setFocusNode(id);
  };
  const reopen = (id: string): void => setClosed({ key: `${id}|`, closed: false });
  return { open: !closed.closed, close: () => setClosed({ key, closed: true }), focusNode, onFocused, reopen, onKeyDown };
}

/**
 * Moves the focus out of the closing drawer (screen spec §3.8, M7 of the design check): to the selected block on the
 * canvas, or to the work area (the canvas, or the toolbar in the list view).
 * @param editor - The graph editor.
 * @param from - An element inside the editor.
 */
function focusAfterDrawer(editor: GraphEditor, from: HTMLElement | null): void {
  const root = from?.closest<HTMLElement>(".wf-editor") ?? null;
  const canvas = root?.querySelector<HTMLElement>(`[${REGION_ATTRIBUTE}='canvas']`);
  const only = editor.selection.nodes.size === 1 ? [...editor.selection.nodes][0] : undefined;
  if (canvas !== null && canvas !== undefined && only !== undefined) {
    focusBlock(canvas, only);
  } else {
    focusWorkArea(root);
  }
}

/** Props of {@link EditorInspector}. */
export interface EditorInspectorProps {
  editor: GraphEditor;
  blocks: readonly BlockType[];
  version: WorkflowVersion;
  projectId: string;
  panel: InspectorPanel;
  /** "column" beside the canvas on desktops, "drawer" on tablets (one block selected); phones have none. */
  layout: "column" | "drawer";
}

/**
 * The inspector of the editor with its live check (screen spec §2.1, §8.1): a column on desktops, a drawer on tablets
 * that opens for one selected block and keeps the selection when it closes. The drawer has the shared dialog's title
 * and ✕ only; closing it (✕, Esc, or the second Esc of a field) gives the focus back to the block.
 * @param props - The editor, catalog, version, project, open state and layout.
 * @returns The inspector, or nothing while closed.
 */
export function EditorInspector({ editor, blocks, version, projectId, panel, layout }: EditorInspectorProps): ReactNode {
  const { t } = useTranslation();
  const { issues } = useLiveIssues(projectId, editor.document, editor.opened);
  const props = { editor, blocks, version, projectId, issues, focusNode: panel.focusNode, onFocused: panel.onFocused, onClose: panel.close };
  if (layout === "column") {
    return panel.open ? <Inspector {...props} /> : null;
  }
  const one = editor.selection.nodes.size === 1;
  const close = (): void => {
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panel.close();
    focusAfterDrawer(editor, active);
  };
  return (
    <Dialog open={panel.open && one} onClose={close} title={inspectorLabel(editor, t)} variant="drawer" className="wf-inspector wf-inspector--drawer">
      <InspectorContent {...props} onClose={close} drawer />
    </Dialog>
  );
}
