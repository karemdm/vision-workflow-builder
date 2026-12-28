import type { TFunction } from "i18next";
import { buildGraph } from "../inference-graph/graphModel";
import { nodeTitle } from "../inference-graph/nodeText";
import type { BlockType, WorkflowDocument } from "../inference-graph/workflowApi";

/** Prefix of the pinned reference of the Output block (`output@1`). */
const OUTPUT_PREFIX = "output@";

/**
 * Tells whether a workflow document has an Output block, the block that writes the report Predict shows.
 * @param document - The saved document.
 * @returns True when a node uses the Output block (any version).
 */
export function hasOutputBlock(document: WorkflowDocument): boolean {
  return document.nodes.some((node) => node.block.startsWith(OUTPUT_PREFIX));
}

/**
 * Names the blocks of a workflow in run order, for the one-line path under the version.
 * @param document - The saved document.
 * @param catalog - The block catalog.
 * @param t - The translation function.
 * @returns The node titles (the user's label, or the block name).
 */
export function miniPath(document: WorkflowDocument, catalog: readonly BlockType[], t: TFunction): string[] {
  return buildGraph(document, catalog).nodes.map((node) => nodeTitle(node, t));
}
