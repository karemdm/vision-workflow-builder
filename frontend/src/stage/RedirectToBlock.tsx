import type { ReactNode } from "react";
import { Navigate, useLocation, useParams } from "react-router";
import { Loading } from "../canvas/CanvasPage";
import { useProjectId } from "../navigation/useProjectId";
import { blockHref, canvasHref } from "./blockPaths";
import { blockType, useLatestGraph, type LatestGraph } from "./useBlockScreen";

/** Props of {@link RedirectToBlock}. */
export interface RedirectToBlockProps {
  /** The block type whose first block in run order the old URL now lives in; none sends every visit to the canvas. */
  type?: string;
  /** The tab of that block, such as `results`; none lands on its default tab. */
  tab?: string;
  /** Whether what followed the old route (its `*`) follows the tab, such as `runs/r1`. */
  keepRest?: boolean;
}

/**
 * The first block of a type in run order on the latest canvas.
 * @param latest - The latest canvas as a graph.
 * @param type - The block type.
 * @returns The node id, or undefined when the canvas has no such block (or none is saved).
 */
export function firstBlockOf(latest: LatestGraph, type: string): string | undefined {
  if (latest.status !== "ready") {
    return undefined;
  }
  const { graph } = latest;
  return graph.model.nodes.map((node) => node.id).find((id) => {
    const entry = graph.nodes.get(id);
    return entry !== undefined && blockType(entry) === type;
  });
}

/**
 * The redirect of an old stage URL (12-ui-conventions §5, `replace`): to a tab of the first block of a type on the
 * latest canvas, keeping the query string and the hash, or to the canvas when there is no such block. While the
 * canvas loads it shows the loading message.
 * @param props - The block type, its tab and whether the rest of the old path follows.
 * @returns The redirect.
 */
export function RedirectToBlock({ type, tab, keepRest = false }: RedirectToBlockProps): ReactNode {
  const projectId = useProjectId() ?? "";
  const rest = useParams()["*"] ?? "";
  const { search, hash } = useLocation();
  const latest = useLatestGraph(projectId);
  if (type !== undefined && latest.status === "loading") {
    return <Loading />;
  }
  const blockId = type === undefined ? undefined : firstBlockOf(latest, type);
  if (blockId === undefined) {
    return <Navigate to={canvasHref(projectId)} replace />;
  }
  const path = [tab, keepRest ? rest : ""].filter((part) => part !== undefined && part !== "").join("/");
  return <Navigate to={{ pathname: blockHref(projectId, blockId, path), search, hash }} replace />;
}
