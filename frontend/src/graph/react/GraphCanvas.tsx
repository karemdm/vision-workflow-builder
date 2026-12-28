import { useEffect, useId, useMemo, useRef, useState, type Dispatch, type DragEvent, type FocusEvent, type KeyboardEvent, type ReactNode, type SetStateAction } from "react";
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
import { GRID, boundingBox } from "../placement";
import { NO_SELECTION, type GraphEndpoint, type GraphModel, type GraphNode, type Point, type Selection } from "../types";
import { MAX_ZOOM, MIN_ZOOM, revealRect } from "../viewport";
import { REGION_ATTRIBUTE, canvasShortcut, editShortcut, focusBlock, moveInCanvas, moveInNode, openShortcut } from "./editorKeys";
import { mergeNodes, titlesOf, toFlowEdges, toFlowNodes } from "./flowElements";
import { NodeShell, NodeViewContext, type NodePresenter, type ShellFlowNode } from "./NodeShell";
import { useViewInUrl } from "./useViewInUrl";
import { FIT_OPTIONS, ZoomControls } from "./ZoomControls";

/** Node types of the canvas. */
const NODE_TYPES: NodeTypes = { shell: NodeShell };

/** Drag data type of a palette row dropped onto the canvas; its value is the block type to add. */
export const BLOCK_DRAG_TYPE = "application/x-vwb-block";

/** Spacing of the dot grid, in canvas units. */
const GRID_GAP = 16;

/** The editing state and actions the canvas uses; an editor that cannot edit is read-only. */
export interface CanvasEditor {
  selection: Selection;
  setSelection: Dispatch<SetStateAction<Selection>>;
  readOnly: boolean;
  /** Moves nodes as one undo step; returns false when the move was refused (read-only or locked). */
  move: (positions: ReadonlyMap<string, Point>) => boolean;
  connect: (source: GraphEndpoint, target: GraphEndpoint) => void;
  /** Checks a connection before it is made. */
  check: (source: GraphEndpoint, target: GraphEndpoint) => { ok: boolean };
  deleteSelection: () => void;
  /** Duplicates the selected nodes and selects the copies; returns their ids. */
  duplicateSelection: () => string[];
  selectAll: () => void;
  tidy: () => void;
  /** How many times Tidy up ran, so the canvas fits the view after each run. */
  tidyRuns: number;
}

/** The texts of a canvas that name the document it draws (a workflow, a pipeline). */
export interface CanvasCopy {
  /** `aria-roledescription` of the canvas widget, such as "workflow canvas". */
  roleDescription: string;
  /** Name of the canvas region. */
  label: string;
  /** The keyboard help (shown once as a hint), editable and read-only. */
  help: string;
  helpReadOnly: string;
  /** The help of a node and of an edge, editable and read-only. */
  nodeHelp: string;
  nodeHelpReadOnly: string;
  edgeHelp: string;
  edgeHelpReadOnly: string;
}

/** Props of {@link GraphCanvas}. */
export interface GraphCanvasProps {
  /** The graph to draw, nodes in run order. */
  graph: GraphModel;
  editor: CanvasEditor;
  presenter: NodePresenter;
  /** The body slot of each node, between its head and its ports. */
  renderNodeBody: (node: GraphNode) => ReactNode;
  copy: CanvasCopy;
  /** Opens quick add (`/` or `A`). */
  onQuickAdd: () => void;
  /** Adds the block of a dropped palette row at a canvas point. */
  onDropBlock: (type: string, point: Point) => void;
  /** Holds back the write of the view to the URL, as long as the leave dialog is open. */
  viewWritePaused?: boolean;
  /** Runs on a click or tap on a block (on tablets it opens the inspector drawer again, even for the selected block). */
  onNodeClick?: (id: string) => void;
  /** Opens a block's screen: a double-click on it or `O` on the focused block. Without it neither does anything. */
  onNodeOpen?: (id: string) => void;
}

/**
 * Turns a React Flow connection into its two ends.
 * @param connection - The connection.
 * @returns The output end and the input end.
 */
function endsOf(connection: Connection): [GraphEndpoint, GraphEndpoint] {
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
 * The React Flow nodes and edges of the editor, kept in step with its graph and selection: selecting changes the
 * editor selection, and a position without "dragging" (a drag ends, an arrow key moves) becomes one undo step.
 * @param props - The canvas props.
 * @returns The nodes, the edges and their change handlers.
 */
function useFlowState({ graph, editor, presenter }: GraphCanvasProps) {
  const { t } = useTranslation();
  const { selection, readOnly, setSelection } = editor;
  const flowNodes = useMemo(() => toFlowNodes(graph, presenter, t, readOnly), [graph, presenter, t, readOnly]);
  const [nodes, setNodes] = useState(() => mergeNodes([], flowNodes, selection.nodes));
  const [synced, setSynced] = useState({ flowNodes, selection });
  if (synced.flowNodes !== flowNodes || synced.selection !== selection) {
    setSynced({ flowNodes, selection });
    setNodes(mergeNodes(nodes, flowNodes, selection.nodes));
  }
  const edges = useMemo(() => toFlowEdges(graph, selection, titlesOf(graph, presenter), t), [graph, selection, presenter, t]);
  const onNodesChange = (changes: NodeChangeset<ShellFlowNode>): void => {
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
 * @param presenter - The node presenter, for the size of each node.
 */
function revealNodes(flow: ReturnType<typeof useReactFlow<ShellFlowNode>>, element: HTMLElement, ids: readonly string[], presenter: NodePresenter): void {
  const boxes = ids.flatMap((id) => {
    const node = flow.getNode(id);
    return node === undefined ? [] : [{ ...node.position, ...presenter.box(node.data.node) }];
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
function useCanvasInput({ graph, editor, presenter, onQuickAdd, onDropBlock, onNodeOpen }: GraphCanvasProps) {
  const flow = useReactFlow<ShellFlowNode>();
  // The copies are revealed a few frames later, with the presenter of the graph that holds them.
  const latest = useRef(presenter);
  useEffect(() => {
    latest.current = presenter;
  }, [presenter]);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (moveInNode(event) || moveInCanvas(event, graph.nodes.map((node) => node.id)) || (onNodeOpen !== undefined && openShortcut(event, onNodeOpen))) {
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
            focusBlock(canvas, first, () => revealNodes(flow, canvas, copies, latest.current));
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
    const type = event.dataTransfer.getData(BLOCK_DRAG_TYPE);
    if (!editor.readOnly && type !== "") {
      event.preventDefault();
      onDropBlock(type, flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }));
    }
  };
  return { onKeyDown, onDragOver, onDrop };
}

/**
 * The graph canvas (screen spec §2.1, §4, §5) of the workflow editor and the project canvas: Tab visits the blocks in
 * run order, then the edges, then the zoom control; a dot grid; zoom 25 %–200 % with the view kept in the URL; the
 * floating zoom control and the keyboard shortcuts of §8.2. Each node is drawn by the node shell with the editor's
 * presenter and body slot. Unless the graph is read-only, blocks move (snapped to an 8-unit grid, one undo step per drag or arrow key), ports connect
 * by dragging (refused with the reason when incompatible), palette rows drop onto it, and Delete, Ctrl/⌘+A,
 * Ctrl/⌘+D, Shift+L, `/` and Esc edit the selection. It must be inside a `ReactFlowProvider` (the toolbar shares it).
 * @param props - The graph, the editor, the presenter and body slot, the texts and the add callbacks.
 * @returns The canvas region.
 */
export function GraphCanvas(props: GraphCanvasProps): ReactNode {
  const { editor, presenter, renderNodeBody, copy } = props;
  const helpId = useId();
  const region = useRef<HTMLDivElement>(null);
  const { initial, onMove } = useViewInUrl(region, props.viewWritePaused);
  const { readOnly } = editor;
  const { nodes, edges, onNodesChange, onEdgesChange } = useFlowState(props);
  const view = useMemo(() => ({ presenter, renderNodeBody }), [presenter, renderNodeBody]);
  const { onKeyDown, onDragOver, onDrop } = useCanvasInput(props);
  useFitAfterTidy(editor.tidyRuns);
  const hint = useKeyboardHint();

  // React Flow's wrapper is the canvas widget (it has role="application"): it takes the focus, the name and the keys.
  // The wrapper only takes palette rows dropped onto the canvas; the mouse-free way to add is quick add.
  return (
    <NodeViewContext.Provider value={view}>
      {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions */}
      <div ref={region} className="wf-canvas" onDragOver={onDragOver} onDrop={onDrop}>
        <ReactFlow
          aria-roledescription={copy.roleDescription}
          aria-label={copy.label}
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
          onNodeDoubleClick={(_event, node) => props.onNodeOpen?.(node.id)}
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
            "node.a11yDescription.default": readOnly ? copy.nodeHelpReadOnly : copy.nodeHelp,
            "node.a11yDescription.keyboardDisabled": copy.nodeHelpReadOnly,
            "edge.a11yDescription.default": readOnly ? copy.edgeHelpReadOnly : copy.edgeHelp,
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
          {readOnly ? copy.helpReadOnly : copy.help}
        </p>
      </div>
    </NodeViewContext.Provider>
  );
}
