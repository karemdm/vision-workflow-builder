import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useReadOnlyEditor } from "../../src/canvas/useReadOnlyEditor";
import type { GraphModel } from "../../src/graph/types";
import { Providers } from "../helpers/render";

const GRAPH: GraphModel = { nodes: [], edges: [] };

describe("useReadOnlyEditor", () => {
  it("keeps a selection that can change", () => {
    const { result } = renderHook(() => useReadOnlyEditor(GRAPH), { wrapper: Providers });
    act(() => result.current.setSelection({ nodes: new Set(["a"]), edges: new Set() }));
    expect([...result.current.selection.nodes]).toEqual(["a"]);
  });

  it("refuses every edit", () => {
    const { result } = renderHook(() => useReadOnlyEditor(GRAPH), { wrapper: Providers });
    const editor = result.current;
    expect(editor.readOnly).toBe(true);
    expect(editor.move(new Map())).toBe(false);
    expect(editor.check({ node: "a", port: "x" }, { node: "b", port: "y" })).toEqual({ ok: false });
    expect(editor.duplicateSelection()).toEqual([]);
    expect(() => [editor.connect, editor.deleteSelection, editor.selectAll, editor.tidy].forEach((edit) => edit({ node: "a", port: "x" }, { node: "b", port: "y" }))).not.toThrow();
  });
});
