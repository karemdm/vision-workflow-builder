import { describe, expect, it } from "vitest";
import type { BrowserStorage } from "../../src/storage/browserStorage";
import {
  MAX_DRAFT_CHARS,
  WORKFLOW_DRAFT_FORMAT,
  draftKey,
  readDraft,
  removeDraft,
  sameDocument,
  writeDraft,
  type WorkflowDraft,
} from "../../src/workflow/workflowDraft";
import { CHAIN, node, workflowDocument } from "../helpers/workflow";

/** In-memory storage. */
function memory(initial: Record<string, string> = {}): BrowserStorage & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => data[key] ?? null,
    setItem: (key, value) => {
      data[key] = value;
    },
    removeItem: (key) => {
      Reflect.deleteProperty(data, key);
    },
  };
}

/** A storage whose every call throws, like a blocked or full one. */
const BROKEN: BrowserStorage = {
  getItem: () => {
    throw new Error("blocked");
  },
  setItem: () => {
    throw new Error("quota");
  },
  removeItem: () => {
    throw new Error("blocked");
  },
};

/** A draft of CHAIN based on version 3. */
const DRAFT: WorkflowDraft = { base: 3, savedAt: "2026-12-25T10:42:00.000Z", document: CHAIN };

/** The stored text of a record. */
const stored = (record: unknown): Record<string, string> => ({ [draftKey("p1")]: JSON.stringify(record) });

describe("workflowDraft", () => {
  it("keys drafts by project, and reads back what it wrote, with or without a base version", () => {
    const storage = memory();
    expect(draftKey("p1")).toBe("vwb.workflowDraft.p1");
    expect(readDraft(storage, "p1")).toBeNull();
    expect(writeDraft(storage, "p1", DRAFT)).toBe(true);
    expect(readDraft(storage, "p1")).toEqual(DRAFT);
    writeDraft(storage, "p1", { ...DRAFT, base: null });
    expect(readDraft(storage, "p1")?.base).toBeNull();
    const skipping = { ...DRAFT, document: workflowDocument([node("d", "detect@1", { class_set: [null, "c1"] })]) };
    writeDraft(storage, "p1", skipping);
    expect(readDraft(storage, "p1")).toEqual(skipping);
    expect(readDraft(storage, "p2")).toBeNull();
    removeDraft(storage, "p1");
    expect(storage.data).toEqual({});
  });

  it.each([
    ["text that is not JSON", null],
    ["another format", { ...DRAFT, format: WORKFLOW_DRAFT_FORMAT + 1 }],
    ["a base that is not a version number", { ...DRAFT, format: WORKFLOW_DRAFT_FORMAT, base: 0 }],
    ["a time that is not a date", { ...DRAFT, format: WORKFLOW_DRAFT_FORMAT, savedAt: "soon" }],
    ["a document without nodes", { ...DRAFT, format: WORKFLOW_DRAFT_FORMAT, document: { schema_version: 1, edges: [] } }],
    ["a node with a bad class set", { ...DRAFT, format: WORKFLOW_DRAFT_FORMAT, document: workflowDocument([node("a", "nms@1", { class_set: [1] as unknown as string[] })]) }],
    ["an edge without ends", { ...DRAFT, format: WORKFLOW_DRAFT_FORMAT, document: { ...CHAIN, edges: [{ id: "e", source: "a" }] } }],
  ])("drops and removes a stored draft with %s", (_case, record) => {
    const storage = memory(record === null ? { [draftKey("p1")]: "{not json" } : stored(record));
    expect(readDraft(storage, "p1")).toBeNull();
    expect(storage.data).toEqual({});
  });

  it("drops a stored draft that is too long, and does not write one", () => {
    const huge = { ...DRAFT, document: workflowDocument([node("a", "nms@1", { ui: { label: "x".repeat(MAX_DRAFT_CHARS) } })]) };
    const storage = memory(stored({ format: WORKFLOW_DRAFT_FORMAT, ...huge }));
    expect(readDraft(storage, "p1")).toBeNull();
    expect(storage.data).toEqual({});
    expect(writeDraft(storage, "p1", huge)).toBe(false);
    expect(storage.data).toEqual({});
  });

  it("survives a blocked or full storage", () => {
    expect(readDraft(BROKEN, "p1")).toBeNull();
    expect(writeDraft(BROKEN, "p1", DRAFT)).toBe(false);
    expect(() => removeDraft(BROKEN, "p1")).not.toThrow();
  });

  it("compares documents by content, whatever the order of their keys", () => {
    const reordered = { edges: CHAIN.edges, nodes: CHAIN.nodes.map((entry) => ({ ui: entry.ui, class_set: entry.class_set, params: entry.params, block: entry.block, id: entry.id })), schema_version: 1 };
    expect(sameDocument(CHAIN, reordered)).toBe(true);
    expect(sameDocument(CHAIN, { ...CHAIN, edges: [] })).toBe(false);
  });
});
