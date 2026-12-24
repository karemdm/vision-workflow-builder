import { ReactFlowProvider } from "@xyflow/react";
import { buildGraph } from "../../src/workflow/graphModel";
import { WorkflowCanvas } from "../../src/workflow/WorkflowCanvas";
import type { BlockType, WorkflowDocument } from "../../src/workflow/workflowApi";
import { renderInRouter, type RenderOptions } from "./render";
import { CATALOG, CHAIN, stubFlowDom } from "./workflow";

/**
 * Renders the read-only canvas of a document at a URL, with React Flow's jsdom stubs.
 * @param document - The workflow document; the class filter, score filter and NMS chain by default.
 * @param options - The URL path, the catalog and the render options.
 * @returns The render result and the router.
 */
export function renderCanvas(document: WorkflowDocument = CHAIN, options: RenderOptions & { path?: string; catalog?: BlockType[] } = {}) {
  stubFlowDom();
  return renderInRouter(
    <ReactFlowProvider>
      <WorkflowCanvas graph={buildGraph(document, options.catalog ?? CATALOG)} />
    </ReactFlowProvider>,
    options,
  );
}
