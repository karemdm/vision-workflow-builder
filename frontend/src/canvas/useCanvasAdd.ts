/**
 * Adding blocks to the canvas (screen spec §7.1, §7.2): at a dropped point, at the view centre, or after the only
 * selected block (linked when exactly one pair fits). The new block is panned into view and takes the focus; added
 * after a block but not linked, the connect list of its first input opens. Adapted from the workflow editor's
 * `useAddBlock` (`blocks/predict/graph/WorkflowEditor.tsx`).
 */
import type { RefObject } from "react";
import { useReactFlow } from "@xyflow/react";
import type { ConnectTarget } from "../graph/react/ConnectDialog";
import { REGION_ATTRIBUTE, focusBlock } from "../graph/react/editorKeys";
import type { Point } from "../graph/types";
import { revealRect } from "../graph/viewport";
import type { PipelineBlockType } from "../pipeline/pipelineApi";
import { blockRef } from "./canvasEdit";
import { NODE_WIDTH, nodeHeight } from "./canvasGraph";
import type { CanvasEditing } from "./useCanvasEditor";

/** Distance from the view centre to the top-left corner of a block added there. */
export const CENTRE_OFFSET = { x: NODE_WIDTH / 2, y: 40 };

/** The ways to add a block. */
export interface CanvasAdder {
  /** Adds at the view centre, or after a block when one is given. */
  add: (block: PipelineBlockType, after?: string) => void;
  /** Adds the block of a dropped palette row at a canvas point. */
  drop: (ref: string, point: Point) => void;
}

/**
 * Gives the ways to add a block to the canvas.
 * @param editing - The canvas editor.
 * @param catalogue - The block catalogue.
 * @param main - The element around the canvas (its centre is the view centre).
 * @param openConnect - Opens the connect list of a port.
 * @returns The add functions.
 */
export function useCanvasAdd(editing: CanvasEditing, catalogue: readonly PipelineBlockType[], main: RefObject<HTMLElement | null>, openConnect: (target: ConnectTarget) => void): CanvasAdder {
  const flow = useReactFlow();
  const centre = (): Point => {
    const box = main.current?.getBoundingClientRect();
    const point = box === undefined ? { x: 0, y: 0 } : flow.screenToFlowPosition({ x: box.left + box.width / 2, y: box.top + box.height / 2 });
    return { x: point.x - CENTRE_OFFSET.x, y: point.y - CENTRE_OFFSET.y };
  };
  const place = (block: PipelineBlockType, point: Point, after?: string): void => {
    const result = editing.add(block, point, after);
    if (result === undefined) {
      return;
    }
    const input = block.ports.inputs[0];
    const connect = (): void => {
      if (after !== undefined && !result.linked && input !== undefined) {
        openConnect({ endpoint: { node: result.id, port: input.name }, side: "input" });
      }
    };
    const canvas = main.current?.querySelector<HTMLElement>(`[${REGION_ATTRIBUTE}='canvas']`);
    if (main.current === null || canvas === null || canvas === undefined) {
      connect();
      return;
    }
    revealRect(flow, main.current, { ...result.position, width: NODE_WIDTH, height: nodeHeight(block.ports.inputs.length, block.ports.outputs.length) });
    focusBlock(canvas, result.id, connect);
  };
  return {
    add: (block, after) => place(block, centre(), after),
    drop: (ref, point) => {
      const block = catalogue.find((entry) => blockRef(entry) === ref);
      if (block !== undefined) {
        place(block, point);
      }
    },
  };
}
