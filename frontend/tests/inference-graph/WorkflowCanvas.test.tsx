import { renderHook, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createI18n } from "../../src/i18n/i18n";
import { buildGraph } from "../../src/inference-graph/graphModel";
import { useGraphEditor } from "../../src/inference-graph/useGraphEditor";
import { WorkflowListView, workflowPortActions } from "../../src/inference-graph/WorkflowCanvas";
import { Providers, renderWithProviders } from "../helpers/render";
import { CATALOG, CHAIN, node, workflowDocument } from "../helpers/workflow";

describe("workflowPortActions", () => {
  it("checks with the editor and gives the reason of a refused connection", () => {
    const editor = renderHook(() => useGraphEditor(CHAIN, CATALOG, false), { wrapper: Providers }).result.current;
    const openConnect = vi.fn();
    const actions = workflowPortActions(editor, openConnect, createI18n("en").t);
    expect(actions.check({ node: "f", port: "detections" }, { node: "n", port: "detections" })).toEqual({ ok: true });
    expect(actions.check({ node: "f", port: "detections" }, { node: "n", port: "when" })).toEqual({ ok: false, reason: "Needs boolean; this is detections." });
    expect(actions.openConnect).toBe(openConnect);
  });
});

describe("WorkflowListView", () => {
  it("shows the parameters of each block behind a disclosure, or says they keep their defaults", () => {
    const document = workflowDocument([node("f", "class_filter@1", { params: { mode: "keep", classes: ["car"] } }), node("n", "nms@1")]);
    renderWithProviders(<WorkflowListView graph={buildGraph(document, CATALOG)} />);
    const [filter, nms] = screen.getAllByRole("listitem");
    expect(within(filter as HTMLElement).getByText("Params")).toBeInTheDocument();
    expect(within(filter as HTMLElement).getByText("mode").nextElementSibling).toHaveTextContent("keep");
    expect(within(filter as HTMLElement).getByText("classes").nextElementSibling).toHaveTextContent('["car"]');
    expect(nms).toHaveTextContent("Every parameter has its default value.");
  });
});
