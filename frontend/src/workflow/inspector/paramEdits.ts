import type { DocumentNode, WorkflowDocument } from "../workflowApi";
import { sameValue } from "../../graph/inspector/paramValues";

/**
 * Pure edits of a node's params and name (screen spec §6.1.3, decision D2): only the params the user changed are
 * stored, a value equal to the default removes its key, and a change that changes nothing returns the same document
 * (so the undo history records no step).
 */

/** Longest name of a block (screen spec §6.1.2). */
export const NAME_MAX_LENGTH = 80;

/**
 * Replaces one node of a document.
 * @param document - The document.
 * @param nodeId - The node.
 * @param change - Gives the new node, or the same one to change nothing.
 * @returns The new document; the same one when the node is missing or unchanged.
 */
function withNode(document: WorkflowDocument, nodeId: string, change: (node: DocumentNode) => DocumentNode): WorkflowDocument {
  const nodes = document.nodes.map((node) => (node.id === nodeId ? change(node) : node));
  return nodes.some((node, index) => node !== document.nodes[index]) ? { ...document, nodes } : document;
}

/**
 * Sets one parameter; a value equal to the default removes its key, so the content hash matches an untouched block.
 * @param document - The document.
 * @param nodeId - The node.
 * @param name - The parameter.
 * @param value - The new value.
 * @param fallback - The schema default.
 * @returns The new document.
 */
export function setParam(document: WorkflowDocument, nodeId: string, name: string, value: unknown, fallback: unknown): WorkflowDocument {
  return withNode(document, nodeId, (node) => {
    const stored = Object.hasOwn(node.params, name);
    if (sameValue(value, fallback) || value === undefined) {
      return stored ? { ...node, params: Object.fromEntries(Object.entries(node.params).filter(([key]) => key !== name)) } : node;
    }
    return stored && sameValue(node.params[name], value) ? node : { ...node, params: { ...node.params, [name]: value } };
  });
}

/**
 * Sets the class set of a model slot (`node.class_set`); a node without a class set (not a model slot) is left as is.
 * @param document - The document.
 * @param nodeId - The node.
 * @param set - The new class set.
 * @returns The new document; the same one when nothing changed.
 */
export function setClassSet(document: WorkflowDocument, nodeId: string, set: readonly (string | null)[]): WorkflowDocument {
  return withNode(document, nodeId, (node) => (node.class_set === null || sameValue(node.class_set, set) ? node : { ...node, class_set: [...set] }));
}

/**
 * Removes stored parameters, which then take their defaults.
 * @param document - The document.
 * @param nodeId - The node.
 * @param names - The parameters; all of them when undefined.
 * @returns The new document.
 */
export function resetParams(document: WorkflowDocument, nodeId: string, names?: readonly string[]): WorkflowDocument {
  return withNode(document, nodeId, (node) => {
    const kept = Object.entries(node.params).filter(([key]) => names !== undefined && !names.includes(key));
    return kept.length === Object.keys(node.params).length ? node : { ...node, params: Object.fromEntries(kept) };
  });
}

/**
 * Renames a block (`ui.label`); an empty name removes the label so the block name shows.
 * @param document - The document.
 * @param nodeId - The node.
 * @param name - The new name (trimmed, cut to {@link NAME_MAX_LENGTH}).
 * @returns The new document.
 */
export function renameNode(document: WorkflowDocument, nodeId: string, name: string): WorkflowDocument {
  const label = name.trim().slice(0, NAME_MAX_LENGTH);
  return withNode(document, nodeId, (node) => {
    const current = typeof node.ui.label === "string" ? node.ui.label : "";
    if (current === label) {
      return node;
    }
    const ui = Object.fromEntries(Object.entries(node.ui).filter(([key]) => key !== "label"));
    return { ...node, ui: label === "" ? ui : { ...ui, label } };
  });
}
