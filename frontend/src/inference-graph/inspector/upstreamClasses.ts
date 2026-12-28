import type { GraphView } from "../graphModel";
import type { ProjectClass } from "./inspectorApi";

/**
 * The classes that can reach a block (screen spec §6.1.6c): the union of the class sets of the model slots before
 * it, found by walking the edges backwards. Filters only narrow, so they are walked through; the server's
 * `workflow_class_not_in_upstream` stays authoritative.
 */

/** What reaches a block from upstream. */
export interface UpstreamClasses {
  /** Whether a model slot (a block that finds classes) is upstream at all. */
  hasSlot: boolean;
  /** The class ids that can reach the block. */
  ids: Set<string>;
}

/**
 * Finds the classes that can reach a block.
 * @param graph - The graph.
 * @param nodeId - The block.
 * @returns Whether a model slot is upstream and the reachable class ids.
 */
export function upstreamClasses(graph: GraphView, nodeId: string): UpstreamClasses {
  const byId = new Map(graph.nodes.map((node) => [node.id, node] as const));
  const seen = new Set<string>([nodeId]);
  const queue = [nodeId];
  const ids = new Set<string>();
  let hasSlot = false;
  for (let current = queue.pop(); current !== undefined; current = queue.pop()) {
    for (const edge of graph.edges.filter((candidate) => candidate.target.node === current)) {
      const source = byId.get(edge.source.node);
      if (source === undefined || seen.has(source.id)) {
        continue;
      }
      seen.add(source.id);
      queue.push(source.id);
      if (source.block?.class_slot === true) {
        hasSlot = true;
        (source.classSet ?? []).forEach((id) => id !== null && ids.add(id));
      }
    }
  }
  return { hasSlot, ids };
}

/**
 * Orders class ids as the project catalog does; ids the catalog does not know go last, in their own order.
 * @param ids - The class ids.
 * @param catalog - The project's classes.
 * @returns The ordered ids.
 */
export function inCatalogOrder(ids: Iterable<string>, catalog: readonly ProjectClass[]): string[] {
  const rank = new Map(catalog.map((entry, index) => [entry.id, index] as const));
  return [...ids].sort((first, second) => (rank.get(first) ?? catalog.length) - (rank.get(second) ?? catalog.length));
}

/**
 * Makes the function that shows a class id as its name.
 * @param catalog - The project's classes.
 * @returns The lookup; an id the catalog does not know shows as itself.
 */
export function classNamer(catalog: readonly ProjectClass[]): (id: string) => string {
  const names = new Map(catalog.map((entry) => [entry.id, entry.name] as const));
  return (id) => names.get(id) ?? id;
}
