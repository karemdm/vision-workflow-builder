import { fireEvent, renderHook, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ConnectTarget } from "../../src/graph/react/ConnectDialog";
import { createI18n } from "../../src/i18n/i18n";
import { useGraphEditor } from "../../src/inference-graph/useGraphEditor";
import type { BlockType, WorkflowDocument } from "../../src/inference-graph/workflowApi";
import { WorkflowConnectDialog, workflowConnectList } from "../../src/inference-graph/WorkflowConnect";
import { Providers, renderWithProviders } from "../helpers/render";
import { CATALOG, CHAIN, block, node, workflowDocument } from "../helpers/workflow";

const en = createI18n("en").t;

/** An editable editor of a document. */
const editorOf = (document: WorkflowDocument = CHAIN, catalog: BlockType[] = CATALOG) =>
  renderHook(() => useGraphEditor(document, catalog, false), { wrapper: Providers });

describe("workflowConnectList", () => {
  it("offers the other ports in run order with what they replace, leaving out the ports already connected", () => {
    const list = workflowConnectList(editorOf().result.current, { endpoint: { node: "f", port: "detections" }, side: "output" }, en);
    expect(list.title).toBe("Connect detections (Class filter) to…");
    const compatible = list.choices.filter((entry) => entry.ok);
    expect(compatible.map((entry) => [entry.label, entry.notes])).toEqual([["NMS › detections (detections)", ["replaces Score and size filter › detections"]]]);
    expect(list.current).toEqual([{ id: "f-s", label: "Score and size filter › detections" }]);
  });

  it("gives the reason of each incompatible port", () => {
    const list = workflowConnectList(editorOf().result.current, { endpoint: { node: "f", port: "detections" }, side: "output" }, en);
    expect(list.choices.filter((entry) => !entry.ok).map((entry) => entry.reason)).toEqual(["Needs boolean; this is detections.", "Needs boolean; this is detections."]);
  });

  it("has no compatible choice when no port of another block fits", () => {
    // A block with only an image output (named like a known block, so its title is translated).
    const image = block({ type: "class_filter", version: 2, inputs: [], outputs: [{ name: "image", kind: "image", required: true }] });
    const document = workflowDocument([node("i", "class_filter@2", { ui: { x: 0, y: 0 } }), node("n", "nms@1", { ui: { x: 400, y: 0 } })]);
    const list = workflowConnectList(editorOf(document, [...CATALOG, image]).result.current, { endpoint: { node: "i", port: "image" }, side: "output" }, en);
    expect(list.choices.some((entry) => entry.ok)).toBe(false);
  });
});

describe("WorkflowConnectDialog", () => {
  it.each([
    [{ endpoint: { node: "f", port: "detections" }, side: "output" }, /^NMS › detections/, "f.detections-n.detections"],
    [{ endpoint: { node: "n", port: "detections" }, side: "input" }, /^Class filter › detections/, "f.detections-n.detections"],
  ] as [ConnectTarget, RegExp, string][])("connects in the direction of the opened port (%j)", (from, option, edgeId) => {
    const hook = editorOf();
    const onClose = vi.fn();
    renderWithProviders(<WorkflowConnectDialog from={from} editor={hook.result.current} onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: option }));
    expect(hook.result.current.document.edges.map((entry) => entry.id)).toContain(edgeId);
    expect(onClose).toHaveBeenCalled();
  });

  it("disconnects a current connection", () => {
    const hook = editorOf();
    renderWithProviders(<WorkflowConnectDialog from={{ endpoint: { node: "s", port: "detections" }, side: "input" }} editor={hook.result.current} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));
    expect(hook.result.current.document.edges.map((entry) => entry.id)).toEqual(["s-n"]);
  });
});
