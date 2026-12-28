/**
 * Which links a canvas document may take (screen spec §5.2, §7.1, §7.2): the check of one link before it is made,
 * the ports the keyboard connect list offers, the pairs "Add after" can link on its own, and the blocks the Next
 * chips suggest. Pure: no React. Adapted from `inference-graph/graphEdit.ts` (`checkConnection`, `connectOptions`).
 */
import type { GraphEndpoint, PortSide } from "../graph/types";
import type { PipelineBlockType, PipelineDocument, PipelineEdge, PipelinePort } from "../pipeline/pipelineApi";
import { findBlock, runOrder } from "./canvasGraph";

/** Why a link is refused. */
export type LinkProblem = "self" | "unknown" | "kind" | "loop" | "duplicate";

/** The answer of {@link checkLink}. */
export interface LinkCheck {
  ok: boolean;
  problem?: LinkProblem;
  /** Kinds of both ends, when they are known. */
  sourceKind?: string;
  targetKind?: string;
  /** The link the new one replaces: an input that takes one link drops its current one. */
  replaces?: PipelineEdge;
}

/** A port of another block the connect list offers. */
export interface LinkOption {
  endpoint: GraphEndpoint;
  kind: string;
  /** The check of the link from the output end to the input end. */
  check: LinkCheck;
}

/**
 * Finds a port of a node in the catalogue.
 * @param document - The document.
 * @param catalogue - The block catalogue.
 * @param endpoint - The node and port.
 * @param side - Which side the port is on.
 * @returns The port, or undefined for an unknown node, block or port.
 */
export function portOf(document: PipelineDocument, catalogue: readonly PipelineBlockType[], endpoint: GraphEndpoint, side: PortSide): PipelinePort | undefined {
  const node = document.nodes.find((candidate) => candidate.id === endpoint.node);
  const block = node === undefined ? undefined : findBlock(catalogue, node.block);
  const ports = side === "input" ? block?.ports.inputs : block?.ports.outputs;
  return ports?.find((port) => port.name === endpoint.port);
}

/**
 * Tells whether a node can be reached from another by following links.
 * @param edges - The links.
 * @param from - The start node.
 * @param to - The node looked for.
 * @returns True when a path exists.
 */
function reaches(edges: readonly PipelineEdge[], from: string, to: string): boolean {
  const seen = new Set<string>();
  const queue = [from];
  for (let current = queue.pop(); current !== undefined; current = queue.pop()) {
    if (current === to) {
      return true;
    }
    if (!seen.has(current)) {
      seen.add(current);
      queue.push(...edges.filter((edge) => edge.source.node === current).map((edge) => edge.target.node));
    }
  }
  return false;
}

/**
 * Checks a link from an output to an input before it is made: both ports exist, the kinds are the same (10 §3.18
 * `port_kind_mismatch`), the same link is not made twice and no loop appears (`pipeline_cycle`). An input that takes
 * one link replaces its current one (`port_single_link`); an input that takes any number adds the new one.
 * @param document - The document.
 * @param catalogue - The block catalogue.
 * @param source - The output end.
 * @param target - The input end.
 * @returns The answer.
 */
export function checkLink(document: PipelineDocument, catalogue: readonly PipelineBlockType[], source: GraphEndpoint, target: GraphEndpoint): LinkCheck {
  if (source.node === target.node) {
    return { ok: false, problem: "self" };
  }
  const output = portOf(document, catalogue, source, "output");
  const input = portOf(document, catalogue, target, "input");
  const kinds = { sourceKind: output?.kind, targetKind: input?.kind };
  if (output === undefined || input === undefined) {
    return { ok: false, problem: "unknown", ...kinds };
  }
  if (output.kind !== input.kind) {
    return { ok: false, problem: "kind", ...kinds };
  }
  const into = document.edges.filter((edge) => edge.target.node === target.node && edge.target.port === target.port);
  if (into.some((edge) => edge.source.node === source.node && edge.source.port === source.port)) {
    return { ok: false, problem: "duplicate", ...kinds };
  }
  if (reaches(document.edges, target.node, source.node)) {
    return { ok: false, problem: "loop", ...kinds };
  }
  return { ok: true, ...kinds, replaces: input.many ? undefined : into[0] };
}

/**
 * Lists the ports of the other blocks a port could link to (screen spec §4.2 of the editor): their inputs for an
 * output, their outputs for an input, in run order, each with its check.
 * @param document - The document.
 * @param catalogue - The block catalogue.
 * @param from - The port the list was opened from.
 * @param side - Its side.
 * @returns The options.
 */
export function linkOptions(document: PipelineDocument, catalogue: readonly PipelineBlockType[], from: GraphEndpoint, side: PortSide): LinkOption[] {
  const order = runOrder(document.nodes, document.edges);
  return order.flatMap((id) => {
    const node = document.nodes.find((candidate) => candidate.id === id);
    const block = node === undefined ? undefined : findBlock(catalogue, node.block);
    if (block === undefined || id === from.node) {
      return [];
    }
    const ports = side === "output" ? block.ports.inputs : block.ports.outputs;
    return ports.map((port) => {
      const endpoint = { node: id, port: port.name };
      const check = side === "output" ? checkLink(document, catalogue, from, endpoint) : checkLink(document, catalogue, endpoint, from);
      return { endpoint, kind: port.kind, check };
    });
  });
}

/**
 * Lists the links that may go from the outputs of one node to the inputs of another (for "Add after", which links
 * the new block on its own when exactly one pair fits).
 * @param document - The document.
 * @param catalogue - The block catalogue.
 * @param sourceNode - The node the outputs belong to.
 * @param targetNode - The node the inputs belong to.
 * @returns The fitting pairs, output end first.
 */
export function linkPairs(document: PipelineDocument, catalogue: readonly PipelineBlockType[], sourceNode: string, targetNode: string): [GraphEndpoint, GraphEndpoint][] {
  const blockOf = (id: string): PipelineBlockType | undefined => {
    const node = document.nodes.find((candidate) => candidate.id === id);
    return node === undefined ? undefined : findBlock(catalogue, node.block);
  };
  const outputs = blockOf(sourceNode)?.ports.outputs ?? [];
  const inputs = blockOf(targetNode)?.ports.inputs ?? [];
  return outputs.flatMap((output) =>
    inputs
      .map((input): [GraphEndpoint, GraphEndpoint] => [
        { node: sourceNode, port: output.name },
        { node: targetNode, port: input.name },
      ])
      .filter(([source, target]) => checkLink(document, catalogue, source, target).ok),
  );
}

/**
 * The blocks that may follow a node (screen spec §7.2): those with an input that takes the kind of one of its
 * outputs, the node's `suggested_next` first in their manifest order, then the others in catalogue order. Never a
 * chain: each is one block.
 * @param document - The document.
 * @param catalogue - The block catalogue.
 * @param nodeId - The node.
 * @returns The blocks; none for an unknown node or a node without outputs.
 */
export function nextBlocks(document: PipelineDocument, catalogue: readonly PipelineBlockType[], nodeId: string): PipelineBlockType[] {
  const node = document.nodes.find((candidate) => candidate.id === nodeId);
  const block = node === undefined ? undefined : findBlock(catalogue, node.block);
  const kinds = new Set((block?.ports.outputs ?? []).map((port) => port.kind));
  const fitting = catalogue.filter((candidate) => candidate.ports.inputs.some((port) => kinds.has(port.kind)));
  const suggested = block?.suggested_next ?? [];
  const rank = (candidate: PipelineBlockType): number => {
    const index = suggested.indexOf(candidate.type);
    return index < 0 ? suggested.length : index;
  };
  return fitting.map((candidate, index) => ({ candidate, index })).sort((a, b) => rank(a.candidate) - rank(b.candidate) || a.index - b.index).map(({ candidate }) => candidate);
}
