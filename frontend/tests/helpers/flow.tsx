import { useEffect, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ReactFlowProvider } from "@xyflow/react";
import { vi } from "vitest";
import { PortActionsContext } from "../../src/graph/react/NodePort";
import { useGraphEditor, type GraphEditor } from "../../src/inference-graph/useGraphEditor";
import { WorkflowCanvas, workflowPortActions, type WorkflowCanvasProps } from "../../src/inference-graph/WorkflowCanvas";
import type { BlockType, WorkflowDocument } from "../../src/inference-graph/workflowApi";
import { renderInRouter, type RenderOptions } from "./render";
import { CATALOG, CHAIN, stubFlowDom } from "./workflow";

/** The editor of the last rendered canvas, for tests that check its state. */
export const lastEditor: { current: GraphEditor | null } = { current: null };

/** Options of {@link renderCanvas}. */
export interface CanvasOptions extends RenderOptions {
  path?: string;
  catalog?: BlockType[];
  /** Whether the workflow can be edited (default false, the read-only canvas of #62). */
  editable?: boolean;
  /** Why editing is refused for now (the local draft's lock), if it is. */
  lock?: string;
  onQuickAdd?: WorkflowCanvasProps["onQuickAdd"];
  onDropBlock?: WorkflowCanvasProps["onDropBlock"];
  onNodeClick?: WorkflowCanvasProps["onNodeClick"];
  openConnect?: () => void;
}

/** A canvas with its own editor state, as the editor page builds it. */
function CanvasWithEditor({ document, options }: { document: WorkflowDocument; options: CanvasOptions }): ReactNode {
  const { t } = useTranslation();
  const editor = useGraphEditor(document, options.catalog ?? CATALOG, options.editable !== true, options.lock);
  useEffect(() => {
    lastEditor.current = editor;
  });
  const actions = options.editable === true ? workflowPortActions(editor, options.openConnect ?? vi.fn(), t) : null;
  return (
    <PortActionsContext.Provider value={actions}>
      <WorkflowCanvas editor={editor} onQuickAdd={options.onQuickAdd ?? vi.fn()} onDropBlock={options.onDropBlock ?? vi.fn()} onNodeClick={options.onNodeClick} />
    </PortActionsContext.Provider>
  );
}

/**
 * Renders the canvas of a document at a URL, with React Flow's jsdom stubs; read-only unless asked.
 * @param document - The workflow document; the class filter, score filter and NMS chain by default.
 * @param options - The URL path, the catalog, whether it is editable and the render options.
 * @returns The render result and the router.
 */
export function renderCanvas(document: WorkflowDocument = CHAIN, options: CanvasOptions = {}) {
  stubFlowDom();
  return renderInRouter(
    <ReactFlowProvider>
      <CanvasWithEditor document={document} options={options} />
    </ReactFlowProvider>,
    options,
  );
}
