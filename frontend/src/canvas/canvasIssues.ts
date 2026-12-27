/**
 * What the validation strip lists (screen spec §7.1): the graph issues the validate endpoint finds, which a save
 * refuses, and the warnings the canvas finds itself, which only stop a block from running (13 §7.2, decision of
 * 2026-12-27): a required input without a link, and a key parameter without a value. Pure: no React.
 */
import type { TFunction } from "i18next";
import type { PipelineBlockType, PipelineDocument, PipelineIssue } from "../pipeline/pipelineApi";
import { findBlock, type CanvasGraph } from "./canvasGraph";
import { graphTitle, portName } from "./canvasText";

/** How much an entry of the strip matters: an issue stops a save, a warning only a run. */
export type IssueSeverity = "error" | "warning";

/** One entry of the validation strip. */
export interface CanvasIssue {
  /** Stable key of the entry in its list. */
  key: string;
  severity: IssueSeverity;
  /** What is wrong and what to do. */
  text: string;
  /** The block the entry is about, for Show me. */
  node?: string;
  /** The link the entry is about. */
  edge?: string;
}

/**
 * The words of the graph issues of a validate answer (`canvas.issues.<code>`, the server's English message for an
 * unknown code).
 * @param issues - The issues of the answer.
 * @param graph - The canvas graph, for the block titles.
 * @param t - The translation function.
 * @returns The strip entries.
 */
export function graphIssues(issues: readonly PipelineIssue[], graph: CanvasGraph, t: TFunction): CanvasIssue[] {
  return issues.map((issue, index) => {
    const node = issue.node_id ?? undefined;
    const values = { block: node === undefined ? "" : graphTitle(graph, node, t), port: issue.port == null ? "" : portName(issue.port, t) };
    return {
      key: `${issue.code}:${index}`,
      severity: "error",
      text: t(`canvas.issues.${issue.code}`, { defaultValue: issue.message, ...values }),
      node,
      edge: issue.edge_id ?? undefined,
    };
  });
}

/**
 * Tells whether a key parameter has no value: absent without a default, null, or empty text.
 * @param block - The catalogue block.
 * @param params - The node's parameters.
 * @param name - The parameter.
 * @returns True when it is missing.
 */
export function paramMissing(block: PipelineBlockType, params: Record<string, unknown>, name: string): boolean {
  const properties = block.params_schema.properties;
  const schema = typeof properties === "object" && properties !== null ? (properties as Record<string, unknown>)[name] : undefined;
  const fallback = typeof schema === "object" && schema !== null ? (schema as Record<string, unknown>).default : undefined;
  const value = name in params ? params[name] : fallback;
  return value === undefined || value === null || (typeof value === "string" && value.trim() === "");
}

/**
 * The name of a parameter for people: `canvas.param.<name>`, else the schema's title, else the name.
 * @param block - The catalogue block.
 * @param name - The parameter.
 * @param t - The translation function.
 * @returns The name.
 */
export function paramName(block: PipelineBlockType, name: string, t: TFunction): string {
  const properties = block.params_schema.properties as Record<string, { title?: unknown }> | undefined;
  const title = properties?.[name]?.title;
  return t(`canvas.param.${name}`, { defaultValue: typeof title === "string" ? title : name });
}

/**
 * The warnings of the canvas, block by block in run order: each required input without a link, and each key
 * parameter (the manifest's summary fields) without a value. Neither stops a save; both stop a run of that block.
 * @param document - The document.
 * @param catalogue - The block catalogue.
 * @param graph - The canvas graph of the document.
 * @param t - The translation function.
 * @returns The strip entries.
 */
export function runWarnings(document: PipelineDocument, catalogue: readonly PipelineBlockType[], graph: CanvasGraph, t: TFunction): CanvasIssue[] {
  return graph.model.nodes.flatMap((drawn) => {
    const node = document.nodes.find((candidate) => candidate.id === drawn.id);
    const block = node === undefined ? undefined : findBlock(catalogue, node.block);
    if (node === undefined || block === undefined) {
      return [];
    }
    const title = graphTitle(graph, node.id, t);
    const linked = new Set(document.edges.filter((edge) => edge.target.node === node.id).map((edge) => edge.target.port));
    const inputs = block.ports.inputs
      .filter((port) => port.required && !linked.has(port.name))
      .map((port): CanvasIssue => ({ key: `input:${node.id}:${port.name}`, severity: "warning", node: node.id, text: t("canvas.check.inputUnlinked", { block: title, port: portName(port.name, t) }) }));
    const params = block.summary_fields
      .filter((name) => paramMissing(block, node.params, name))
      .map((name): CanvasIssue => ({ key: `param:${node.id}:${name}`, severity: "warning", node: node.id, text: t("canvas.check.paramMissing", { block: title, param: paramName(block, name, t) }) }));
    return [...inputs, ...params];
  });
}

/**
 * Counts the entries of each block, for the badge on its node.
 * @param issues - The strip entries.
 * @returns The count per node id.
 */
export function issuesPerNode(issues: readonly CanvasIssue[]): Map<string, number> {
  const counts = new Map<string, number>();
  issues.forEach((issue) => {
    if (issue.node !== undefined) {
      counts.set(issue.node, (counts.get(issue.node) ?? 0) + 1);
    }
  });
  return counts;
}
