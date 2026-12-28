import { act, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { createI18n } from "../../../src/i18n/i18n";
import { inspectorLabel } from "../../../src/inference-graph/inspector/Inspector";
import { currentEditor, installInspectorApi, renderInspector } from "../../helpers/inspector";
import { node, workflowDocument } from "../../helpers/workflow";

describe("Inspector", () => {
  it("is a region named after the one selected block, and plainly otherwise", () => {
    installInspectorApi();
    renderInspector(workflowDocument([node("n", "nms@1"), node("f", "class_filter@1")]));
    const region = screen.getByRole("complementary", { name: "Block settings: NMS" });
    expect(region).toHaveAttribute("data-wf-region", "inspector");
    act(() => currentEditor().setSelection({ nodes: new Set(["n", "f"]), edges: new Set() }));
    expect(screen.getByRole("complementary", { name: "Block settings" })).toBeInTheDocument();
    expect(inspectorLabel(currentEditor(), createI18n("pt").t)).toBe("Configurações do bloco");
  });

  it("starts afresh for another block", () => {
    installInspectorApi();
    renderInspector(workflowDocument([node("n", "nms@1"), node("m", "nms@1", { ui: { label: "Second" } })]));
    act(() => screen.getByRole("tab", { name: "Ports" }).click());
    act(() => currentEditor().setSelection({ nodes: new Set(["m"]), edges: new Set() }));
    expect(screen.getByRole("tab", { name: "Params" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveValue("Second");
  });
});
