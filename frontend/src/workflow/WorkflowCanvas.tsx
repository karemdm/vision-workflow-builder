import { useEffect, useId, useMemo, useRef, useState, type DragEvent, type FocusEvent, type KeyboardEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  Background,
  BackgroundVariant,
  Panel,
  ReactFlow,
  useReactFlow,
  type Connection,
  type EdgeChangeset,
  type NodeChangeset,
  type NodeTypes,
} from "@xyflow/react";
import { BlockNode, type BlockFlowNode } from "./BlockNode";
import { BLOCK_DRAG_TYPE } from "./BlockPalette";
import { REGION_ATTRIBUTE, canvasShortcut, editShortcut, focusBlock, moveInCanvas, moveInNode } from "./editorKeys";
import { mergeNodes, toFlowEdges, toFlowNodes } from "./flowElements";
import { NODE_WIDTH, nodeHeight } from "./graphModel";
import { GRID, boundingBox } from "../graph/placement";
import type { Point } from "../graph/types";
import { K } from "./nodeText";
import { NO_SELECTION, type GraphEditor } from "./useGraphEditor";
import { useViewInUrl } from "./useViewInUrl";
import { MAX_ZOOM, MIN_ZOOM, revealRect } from "../graph/viewport";
import { FIT_OPTIONS, ZoomControls } from "./ZoomControls";

/** Node types of the canvas. */
const NODE_TYPES: NodeTypes = { block: BlockNode };

/** Spacing of the dot grid, in canvas units. */
const GRID_GAP = 16;

/** Props of {@link WorkflowCanvas}. */
export interface WorkflowCanvasProps {
  editor: GraphEditor;
  /** Opens quick add (`/` or `A`). */
  onQuickAdd: () => void;
  /** Adds the block of a dropped palette row at a canvas point. */
  onDropBlock: (ref: string, point: Point) => void;
  /** Holds back the write of the view to the URL, as long as the leave dialog is open. */
  viewWritePaused?: boolean;
  /** Runs on a click or tap on a block (on tablets it opens the inspector drawer again, even for the selected block). */
  onNodeClick?: (id: string) => void;
}

/**
 * Turns a React Flow connection into its two ends.
 * @param connection - The connection.
 * @returns The output end and the input end.
 */
function endsOf(connection: Connection): [{ node: string; port: string }, { node: string; port: string }] {
  return [
    { node: connection.source, port: connection.sourceHandle ?? "" },
    { node: connection.target, port: connection.targetHandle ?? "" },
  ];
}

/**
 * Applies select changes to a set of selected ids.
 * @param current - The selected ids.
 * @param picked - The select changes.
 * @returns The new set.
 */
function toggled(current: ReadonlySet<string>, picked: readonly { id: string; selected: boolean }[]): Set<string> {
  const next = new Set(current);
  picked.forEach((change) => (change.selected ? next.add(change.id) : next.delete(change.id)));
  return next;
}

/**
 * The React Flow nodes and edges of the editor, kept in step with its document and selection: selecting changes the
 * editor selection, and a position without "dragging" (a drag ends, an arrow key moves) becomes one undo step.
 * @param editor - The graph editor.
 * @returns The nodes, the edges and their change handlers.
 */
function useFlowState(editor: GraphEditor) {
  const { t } = useTranslation();
  const { graph, selection, readOnly, setSelection } = editor;
  const flowNodes = useMemo(() => toFlowNodes(graph, t, readOnly), [graph, t, readOnly]);
  const [nodes, setNodes] = useState(() => mergeNodes([], flowNodes, selection.nodes));
  const [synced, setSynced] = useState({ flowNodes, selection });
  if (synced.flowNodes !== flowNodes || synced.selection !== selection) {
    setSynced({ flowNodes, selection });
    setNodes(mergeNodes(nodes, flowNodes, selection.nodes));
  }
  const edges = useMemo(() => toFlowEdges(graph, selection, t), [graph, selection, t]);
  const onNodesChange = (changes: NodeChangeset<BlockFlowNode>): void => {
    const picked = changes.getByType("select");
    if (picked.length > 0) {
      setSelection((current) => ({ ...current, nodes: toggled(current.nodes, picked) }));
    }
    const moved = changes.getByType("position").flatMap((change) => (change.dragging !== true && change.position !== undefined ? [[change.id, change.position] as const] : []));
    setNodes((current) => changes.applyTo(current));
    if (moved.length > 0 && !editor.move(new Map(moved))) {
      // A refused move (read-only or locked) snaps the blocks back to where the document has them.
      setNodes(mergeNodes([], flowNodes, selection.nodes));
    }
  };
  const onEdgesChange = (changes: EdgeChangeset): void => {
    const picked = changes.getByType("select");
    if (picked.length > 0) {
      setSelection((current) => ({ ...current, edges: toggled(current.edges, picked) }));
    }
  };
  return { nodes, edges, onNodesChange, onEdgesChange };
}

/**
 * Fits the view after each Tidy up (from the toolbar, the More menu or Shift+L), so no block ends up off screen or
 * under the zoom control. The runs before the canvas opened are left alone (the URL keeps that view).
 * @param tidyRuns - How many times Tidy up ran.
 */
function useFitAfterTidy(tidyRuns: number): void {
  const flow = useReactFlow();
  const seen = useRef(tidyRuns);
  useEffect(() => {
    if (tidyRuns !== seen.current) {
      seen.current = tidyRuns;
      void flow.fitView(FIT_OPTIONS);
    }
  }, [tidyRuns, flow]);
}

/** What {@link useKeyboardHint} gives the canvas. */
interface KeyboardHint {
  /** Whether the hint is on screen (otherwise it is only the canvas description). */
  shown: boolean;
  /** Handlers for the canvas widget. */
  handlers: {
    onPointerDownCapture: () => void;
    onFocus: (event: FocusEvent<HTMLDivElement>) => void;
    onBlur: (event: FocusEvent<HTMLDivElement>) => void;
  };
}

/**
 * Shows the keyboard hint the first time the canvas itself gets the keyboard focus (`:focus-visible`, screen spec
 * §8.1). A click never opens it, so it never covers the block being clicked; it closes when the focus leaves the
 * canvas or moves into a block.
 * @returns Whether the hint is shown and the canvas handlers.
 */
function useKeyboardHint(): KeyboardHint {
  const [hint, setHint] = useState<"unseen" | "shown" | "seen">("unseen");
  // Set by a press on the canvas, so the focus that follows it is known to come from the pointer.
  const pointer = useRef(false);
  const onFocus = (event: FocusEvent<HTMLDivElement>): void => {
    const own = event.target === event.currentTarget;
    const byKeyboard = own && !pointer.current && event.currentTarget.matches(":focus-visible");
    pointer.current = false;
    if (hint === "unseen" && byKeyboard) {
      setHint("shown");
    }
  };
  const onBlur = (event: FocusEvent<HTMLDivElement>): void => {
    if (hint === "shown" && event.target === event.currentTarget) {
      setHint("seen");
    }
  };
  return { shown: hint === "shown", handlers: { onPointerDownCapture: () => (pointer.current = true), onFocus, onBlur } };
}

/**
 * Pans the canvas so some blocks are all in view, when they are not (the copies of Ctrl+D).
 * @param flow - The React Flow instance.
 * @param element - The element the canvas fills.
 * @param ids - The node ids.
 */
function revealNodes(flow: ReturnType<typeof useReactFlow<BlockFlowNode>>, element: HTMLElement, ids: readonly string[]): void {
  const boxes = ids.flatMap((id) => {
    const node = flow.getNode(id);
    return node === undefined ? [] : [{ ...node.position, width: NODE_WIDTH, height: nodeHeight(node.data.view) }];
  });
  if (boxes.length > 0) {
    revealRect(flow, element, boundingBox(boxes));
  }
}

/**
 * The keys and drops of the canvas: the walk through ports, the view shortcuts, the editing shortcuts, and palette
 * rows dropped onto it.
 * @param props - The editor and the add callbacks.
 * @returns The key and drag handlers.
 */
function useCanvasInput({ editor, onQuickAdd, onDropBlock }: WorkflowCanvasProps) {
  const flow = useReactFlow<BlockFlowNode>();
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (moveInNode(event) || moveInCanvas(event, editor.graph.nodes.map((node) => node.id))) {
      return;
    }
    const handled = canvasShortcut(event, {
      zoomIn: () => void flow.zoomIn(),
      zoomOut: () => void flow.zoomOut(),
      zoomTo: (zoom) => void flow.zoomTo(zoom),
      fitView: () => void flow.fitView(FIT_OPTIONS),
      panBy: (dx, dy) => {
        const view = flow.getViewport();
        void flow.setViewport({ ...view, x: view.x + dx, y: view.y + dy });
      },
    });
    if (!handled) {
      // Deleting removes the focused block or connection: focus moves to the canvas so the place and Ctrl+Z stay.
      // Duplicating moves the focus to the first copy, which is the one selected, and pans the copies into view.
      const canvas = event.currentTarget;
      editShortcut(event, {
        deleteSelection: () => {
          editor.deleteSelection();
          canvas.focus();
        },
        duplicate: () => {
          const copies = editor.duplicateSelection();
          const [first] = copies;
          if (first !== undefined) {
            focusBlock(canvas, first, () => revealNodes(flow, canvas, copies));
          }
        },
        selectAll: editor.selectAll,
        clearSelection: () => editor.setSelection(NO_SELECTION),
        tidy: editor.tidy,
        quickAdd: onQuickAdd,
      });
    }
  };
  const onDragOver = (event: DragEvent<HTMLDivElement>): void => {
    if (!editor.readOnly && event.dataTransfer.types.includes(BLOCK_DRAG_TYPE)) {
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
    }
  };
  const onDrop = (event: DragEvent<HTMLDivElement>): void => {
    const ref = event.dataTransfer.getData(BLOCK_DRAG_TYPE);
    if (!editor.readOnly && ref !== "") {
      event.preventDefault();
      onDropBlock(ref, flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }));
    }
  };
  return { onKeyDown, onDragOver, onDrop };
}

/**
 * The workflow canvas (screen spec §2.1, §4, §5): Tab visits the blocks in topological order, then the edges, then the
 * zoom control; a dot grid; zoom
 * 25 %–200 % with the view kept in the URL; the floating zoom control and the keyboard shortcuts of §8.2. Unless the
 * workflow is read-only, blocks move (snapped to an 8-unit grid, one undo step per drag or arrow key), ports connect
 * by dragging (refused with the reason when incompatible), palette rows drop onto it, and Delete, Ctrl/⌘+A,
 * Ctrl/⌘+D, Shift+L, `/` and Esc edit the selection. It must be inside a `ReactFlowProvider` (the toolbar shares it).
 * @param props - The editor and the add callbacks.
 * @returns The canvas region.
 */
export function WorkflowCanvas(props: WorkflowCanvasProps): ReactNode {
  const { editor } = props;
  const { t } = useTranslation();
  const helpId = useId();
  const region = useRef<HTMLDivElement>(null);
  const { initial, onMove } = useViewInUrl(region, props.viewWritePaused);
  const { readOnly } = editor;
  const { nodes, edges, onNodesChange, onEdgesChange } = useFlowState(editor);
  const { onKeyDown, onDragOver, onDrop } = useCanvasInput(props);
  useFitAfterTidy(editor.tidyRuns);
  const hint = useKeyboardHint();

  // React Flow's wrapper is the canvas widget (it has role="application"): it takes the focus, the name and the keys.
  // The wrapper only takes palette rows dropped onto the canvas; the mouse-free way to add is quick add.
  return (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <div ref={region} className="wf-canvas" onDragOver={onDragOver} onDrop={onDrop}>
      <ReactFlow
        aria-roledescription={t(`${K}.canvas.roleDescription`)}
        aria-label={t(`${K}.regions.canvas`)}
        aria-describedby={helpId}
        tabIndex={0}
        onKeyDown={onKeyDown}
        {...hint.handlers}
        {...{ [REGION_ATTRIBUTE]: "canvas" }}
        nodes={nodes}
        edges={edges}
        nodeTypes={NODE_TYPES}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeClick={(_event, node) => props.onNodeClick?.(node.id)}
        onConnect={(connection) => editor.connect(...endsOf(connection))}
        isValidConnection={(connection) => editor.check(...endsOf(connection as Connection)).ok}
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
        nodesDraggable={!readOnly}
        nodesConnectable={!readOnly}
        edgesFocusable
        snapToGrid
        snapGrid={[GRID, GRID]}
        deleteKeyCode={null}
        selectionKeyCode="Shift"
        multiSelectionKeyCode={["Shift", "Control", "Meta"]}
        zoomOnDoubleClick={false}
        ariaLabelConfig={{
          "node.a11yDescription.default": t(readOnly ? `${K}.canvas.nodeHelpReadOnly` : `${K}.canvas.nodeHelp`),
          "node.a11yDescription.keyboardDisabled": t(`${K}.canvas.nodeHelpReadOnly`),
          "edge.a11yDescription.default": t(readOnly ? `${K}.canvas.edgeHelpReadOnly` : `${K}.canvas.edgeHelp`),
          // React Flow's own move message is English and assertive; the editor announces moves politely instead.
          "node.a11yDescription.ariaLiveMessage": () => "",
        }}
      >
        <Background variant={BackgroundVariant.Dots} gap={GRID_GAP} className="wf-canvas__grid" />
        <Panel position="bottom-left">
          <ZoomControls />
        </Panel>
      </ReactFlow>
      <p id={helpId} className={hint.shown ? "wf-canvas__hint" : "visually-hidden"}>
        {t(readOnly ? `${K}.canvas.helpReadOnly` : `${K}.canvas.help`)}
      </p>
    </div>
  );
}
