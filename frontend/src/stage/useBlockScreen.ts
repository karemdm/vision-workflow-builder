/**
 * What a block screen reads (stage-data.md §3): the latest saved canvas, the block catalogue and the graph built from
 * them by the canvas's own `buildCanvasGraph`, so the frame names and orders blocks exactly as the canvas does. A
 * block screen always shows a block of the latest canvas: a run points to a saved version (decision Q1).
 */
import { useMemo } from "react";
import { ApiError } from "../api/client";
import { buildCanvasGraph, type CanvasGraph, type CanvasNode } from "../canvas/canvasGraph";
import { NO_CANVAS } from "../canvas/CanvasPage";
import type { PipelineVersion } from "../pipeline/pipelineApi";
import { usePipelineBlocks, usePipelineVersion } from "../pipeline/usePipeline";

/** A block of the latest canvas, ready to draw. */
export interface BlockScreenReady {
  status: "ready";
  /** The latest saved canvas. */
  version: PipelineVersion;
  graph: CanvasGraph;
  /** The block with its catalogue entry. */
  entry: CanvasNode;
  /** The block type without its version, such as `predict`; the registry key of its UI. */
  type: string;
  /** Every block of the canvas, in run order. */
  order: string[];
}

/** The state of a block screen: loading, failed (with a retry), not on the latest canvas, or ready. */
export type BlockScreen = { status: "loading" } | { status: "error"; retry: () => void } | { status: "missing" } | BlockScreenReady;

/**
 * The block type of a node: its catalogue type, or the type part of its pinned `type@version`.
 * @param entry - The node with its block.
 * @returns The type.
 */
export function blockType(entry: CanvasNode): string {
  return entry.block?.type ?? entry.node.block.split("@")[0] ?? entry.node.block;
}

/**
 * Finds a block in a canvas graph.
 * @param graph - The canvas graph.
 * @param version - The canvas version the graph was built from.
 * @param blockId - The block (node id).
 * @returns The ready screen, or the missing state when the canvas does not hold the block.
 */
export function screenOf(graph: CanvasGraph, version: PipelineVersion, blockId: string): BlockScreenReady | { status: "missing" } {
  const entry = graph.nodes.get(blockId);
  if (entry === undefined) {
    return { status: "missing" };
  }
  return { status: "ready", version, graph, entry, type: blockType(entry), order: graph.model.nodes.map((node) => node.id) };
}

/** The latest canvas as a graph: loading, failed (with a retry), none saved yet, or ready. */
export type LatestGraph =
  | { status: "loading" }
  | { status: "error"; retry: () => void }
  | { status: "missing" }
  | { status: "ready"; graph: CanvasGraph; version: PipelineVersion };

/**
 * Loads the latest saved canvas and the catalogue and builds the canvas graph of them.
 * @param projectId - The project.
 * @returns The graph with its version, or why there is none yet.
 */
export function useLatestGraph(projectId: string): LatestGraph {
  const version = usePipelineVersion(projectId, null);
  const catalogue = usePipelineBlocks();
  const graph = useMemo(
    () => (version.data === undefined || catalogue.data === undefined ? undefined : buildCanvasGraph(version.data.document, catalogue.data)),
    [version.data, catalogue.data],
  );
  if (version.error instanceof ApiError && version.error.code === NO_CANVAS) {
    return { status: "missing" };
  }
  if (version.isError || catalogue.isError) {
    return { status: "error", retry: () => void (version.isError ? version.refetch() : catalogue.refetch()) };
  }
  return graph === undefined || version.data === undefined ? { status: "loading" } : { status: "ready", graph, version: version.data };
}

/**
 * Loads the latest canvas and the catalogue and finds one block in them.
 * @param projectId - The project.
 * @param blockId - The block (node id).
 * @returns The state of the block screen.
 */
export function useBlockScreen(projectId: string, blockId: string): BlockScreen {
  const latest = useLatestGraph(projectId);
  return latest.status === "ready" ? screenOf(latest.graph, latest.version, blockId) : latest;
}
