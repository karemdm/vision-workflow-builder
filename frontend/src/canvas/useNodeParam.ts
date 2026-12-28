import { useEffect, useRef } from "react";
import { useSearchParams } from "react-router";
import { NODE_PARAM } from "../stage/blockPaths";
import type { CanvasEditing } from "./useCanvasEditor";

/**
 * Selects the block named by `node=` once, when the canvas opens (12-ui-conventions §5): the block screen's back link
 * comes back to the canvas with its block selected, so the Last run panel shows it. A block the canvas does not hold
 * is ignored. Later selections are not written back to the URL.
 * @param editing - The canvas editor.
 */
export function useNodeParam(editing: CanvasEditing): void {
  const [params] = useSearchParams();
  const wanted = params.get(NODE_PARAM);
  const done = useRef(false);
  const { graph, setSelection } = editing;
  useEffect(() => {
    if (done.current || wanted === null || !graph.nodes.has(wanted)) {
      return;
    }
    done.current = true;
    setSelection({ nodes: new Set([wanted]), edges: new Set() });
  }, [graph, wanted, setSelection]);
}
