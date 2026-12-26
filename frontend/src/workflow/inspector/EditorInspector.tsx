import { useCallback, useState, type KeyboardEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Dialog } from "../../components/Dialog";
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
  return { open: !closed.closed, close: () => setClosed({ key, closed: true }), focusNode, onFocused, onKeyDown };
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
 * that opens for one selected block and keeps the selection when it closes.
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
  return (
    <Dialog open={panel.open && one} onClose={panel.close} title={inspectorLabel(editor, t)} variant="drawer" className="wf-inspector wf-inspector--drawer">
      <InspectorContent {...props} />
    </Dialog>
  );
}
