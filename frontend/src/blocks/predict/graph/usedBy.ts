/**
 * Which Predict blocks of the latest canvas run the project's item graph (stage-predict.md §4.4, "Used by 2 blocks:
 * Predict: street, Predict: night"): those whose `graph` parameter picks a saved version (13-slice1-contracts §5.2).
 */
import type { TFunction } from "i18next";
import type { PipelineBlockType, PipelineDocument, PipelineNode } from "../../../pipeline/pipelineApi";
import { usePipelineBlocks, usePipelineVersion } from "../../../pipeline/usePipeline";

/** The block type of Predict. */
const PREDICT = "predict";

/**
 * Tells whether a Predict node runs a saved item graph (`{"mode": "version", ...}`) rather than the implicit one.
 * @param node - The canvas node.
 * @returns True when its `graph` parameter picks a version.
 */
export function runsItemGraph(node: PipelineNode): boolean {
  const graph = node.params.graph;
  return typeof graph === "object" && graph !== null && (graph as { mode?: unknown }).mode === "version";
}

/**
 * The titles of the Predict blocks that run the item graph, in saved order. A block without its own title gets the
 * block name, numbered from the second Predict block, as on the canvas ("Predict 2").
 * @param document - The latest canvas.
 * @param blocks - The canvas block catalogue.
 * @param t - The translation function.
 * @returns The titles.
 */
export function itemGraphUsers(document: PipelineDocument, blocks: readonly PipelineBlockType[], t: TFunction): string[] {
  const predict = blocks.find((block) => block.type === PREDICT);
  const name = predict === undefined ? PREDICT : t(predict.i18n.name, { defaultValue: PREDICT });
  const nodes = document.nodes.filter((node) => node.block.split("@")[0] === PREDICT);
  return nodes.flatMap((node, index) => {
    if (!runsItemGraph(node)) {
      return [];
    }
    const own = node.title?.trim() ?? "";
    return [own !== "" ? own : index > 0 ? t("canvas.node.titleNumbered", { name, number: index + 1 }) : name];
  });
}

/**
 * Loads the latest canvas and its catalogue and lists the Predict blocks that run the item graph.
 * @param projectId - The project.
 * @param t - The translation function.
 * @returns Their titles; empty while the canvas loads or when there is none.
 */
export function useItemGraphUsers(projectId: string, t: TFunction): string[] {
  const version = usePipelineVersion(projectId, null);
  const blocks = usePipelineBlocks();
  return version.data === undefined || blocks.data === undefined ? [] : itemGraphUsers(version.data.document, blocks.data, t);
}
