import { useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Background, BackgroundVariant, Panel, ReactFlow, useNodesState, useReactFlow, type NodeTypes } from "@xyflow/react";
import { BlockNode, type BlockFlowNode } from "./BlockNode";
import { REGION_ATTRIBUTE, canvasShortcut, moveInNode } from "./editorKeys";
import { toFlowEdges, toFlowNodes } from "./flowElements";
import type { GraphView } from "./graphModel";
import { K } from "./nodeText";
import { useViewInUrl } from "./useViewInUrl";
import { MAX_ZOOM, MIN_ZOOM } from "./viewport";
import { FIT_OPTIONS, ZoomControls } from "./ZoomControls";

/** Node types of the canvas. */
const NODE_TYPES: NodeTypes = { block: BlockNode };

/** Spacing of the dot grid, in canvas units. */
const GRID_GAP = 16;

/** Props of {@link WorkflowCanvas}. */
export interface WorkflowCanvasProps {
  graph: GraphView;
}

/**
 * The read-only workflow canvas (screen spec §2.1, §4.7, §5): blocks in topological Tab order, edges with
 * arrowheads, a dot grid, zoom 25 %–200 % with the view kept in the URL, the floating zoom control and the keyboard
 * shortcuts of §8.2. It must be inside a `ReactFlowProvider` (the toolbar shares it). Re-mount it (with a `key`) for
 * another graph or language.
 * @param props - The graph to draw.
 * @returns The canvas region.
 */
export function WorkflowCanvas({ graph }: WorkflowCanvasProps): ReactNode {
  const { t } = useTranslation();
  const helpId = useId();
  const region = useRef<HTMLDivElement>(null);
  const flow = useReactFlow();
  const { initial, onMove } = useViewInUrl(region);
  const [nodes, , onNodesChange] = useNodesState<BlockFlowNode>(toFlowNodes(graph, t));
  const selected = useMemo(() => new Set(nodes.filter((node) => node.selected === true).map((node) => node.id)), [nodes]);
  const edges = useMemo(() => toFlowEdges(graph, selected, t), [graph, selected, t]);
  const [hint, setHint] = useState<"unseen" | "shown" | "seen">("unseen");

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (!moveInNode(event)) {
      canvasShortcut(event, {
        zoomIn: () => void flow.zoomIn(),
        zoomOut: () => void flow.zoomOut(),
        zoomTo: (zoom) => void flow.zoomTo(zoom),
        fitView: () => void flow.fitView(FIT_OPTIONS),
        panBy: (dx, dy) => {
          const view = flow.getViewport();
          void flow.setViewport({ ...view, x: view.x + dx, y: view.y + dy });
        },
      });
    }
  };

  // React Flow's wrapper is the canvas widget (it has role="application"): it takes the focus, the name and the keys.
  return (
    <div ref={region} className="wf-canvas">
      <ReactFlow
        aria-roledescription={t(`${K}.canvas.roleDescription`)}
        aria-label={t(`${K}.regions.canvas`)}
        aria-describedby={helpId}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onFocus={(event) => setHint(hint === "unseen" && event.target === event.currentTarget ? "shown" : hint)}
        onBlur={(event) => setHint(hint === "shown" && event.target === event.currentTarget ? "seen" : hint)}
        {...{ [REGION_ATTRIBUTE]: "canvas" }}
        nodes={nodes}
        edges={edges}
        nodeTypes={NODE_TYPES}
        onNodesChange={onNodesChange}
        onMove={onMove}
        onInit={(instance) => {
          if (initial !== null) {
            void instance.setCenter(initial.x, initial.y, { zoom: initial.zoom });
          }
        }}
        fitView={initial === null}
        fitViewOptions={FIT_OPTIONS}
        minZoom={MIN_ZOOM}
        maxZoom={MAX_ZOOM}
        proOptions={{ hideAttribution: true }}
        nodesDraggable={false}
        nodesConnectable={false}
        edgesFocusable={false}
        deleteKeyCode={null}
        selectionKeyCode={null}
        zoomOnDoubleClick={false}
        ariaLabelConfig={{
          "node.a11yDescription.default": t(`${K}.canvas.nodeHelp`),
          "node.a11yDescription.keyboardDisabled": t(`${K}.canvas.nodeHelp`),
          // Edges cannot take focus, so they need no keyboard description.
          "edge.a11yDescription.default": "",
        }}
      >
        <Background variant={BackgroundVariant.Dots} gap={GRID_GAP} className="wf-canvas__grid" />
        <Panel position="bottom-left">
          <ZoomControls />
        </Panel>
      </ReactFlow>
      <p id={helpId} className={hint === "shown" ? "wf-canvas__hint" : "visually-hidden"}>
        {t(`${K}.canvas.help`)}
      </p>
    </div>
  );
}
