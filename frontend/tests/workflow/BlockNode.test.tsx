import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderCanvas } from "../helpers/flow";
import { CATALOG, block, edge, node, workflowDocument } from "../helpers/workflow";

/** The drawn node of a title. */
function nodeOf(title: string): HTMLElement {
  const found = screen.getByText(title, { selector: ".wf-node__title" }).closest<HTMLElement>(".wf-node");
  if (found === null) {
    throw new Error(`no node ${title}`);
  }
  return found;
}

describe("BlockNode", () => {
  it("shows the title, version, type and category, and the first classes of a class set", async () => {
    renderCanvas();
    await screen.findByText("Class filter", { selector: ".wf-node__title" });
    const filter = nodeOf("Class filter");
    expect(filter).toHaveTextContent("v1");
    expect(filter.querySelector(".wf-node__meta")).toHaveTextContent("Class filter · Logic");
    expect(filter.querySelector(".wf-node__classes")).toHaveTextContent("classes: car, truck +1");
    expect(nodeOf("NMS").querySelector(".wf-node__classes")).toBeNull();
  });

  it.each([
    [["car"], "classes: car"],
    [[null, "car"], "classes: car"],
    [[], null],
  ])("writes the class set %j", async (classes, text) => {
    renderCanvas(workflowDocument([node("a", "class_filter@1", { class_set: classes })]));
    await screen.findByText("Class filter", { selector: ".wf-node__title" });
    expect(nodeOf("Class filter").querySelector(".wf-node__classes")?.textContent ?? null).toBe(text);
  });

  it("uses the label as the title and points out a newer block version", async () => {
    const catalog = [...CATALOG, block({ type: "nms", version: 2 })];
    renderCanvas(workflowDocument([node("a", "nms@1", { ui: { label: "Merge boxes" } })]), { catalog });
    await screen.findByText("Merge boxes", { selector: ".wf-node__title" });
    const merge = nodeOf("Merge boxes");
    expect(merge).toHaveTextContent("v1 ↑");
    expect(merge.querySelector(".wf-node__newer")).toHaveAccessibleDescription("Version 2 of this block exists");
    expect(merge.querySelector(".wf-node__meta")).toHaveTextContent("NMS · Logic");
  });

  it("draws a block that is not installed with a dashed border and the ports its edges use", async () => {
    renderCanvas(workflowDocument([node("a", "slice@1"), node("b")], [edge("a", "b", "tiles")]));
    await screen.findByText("slice", { selector: ".wf-node__title" });
    const slice = nodeOf("slice");
    expect(slice).toHaveClass("wf-node--missing");
    expect(slice.querySelector(".wf-node__meta")).toHaveTextContent("Unknown block: slice@1");
    expect(slice).not.toHaveTextContent("optional");
    expect(screen.getByRole("button", { name: "tiles output (unknown type), connected to NMS › detections", hidden: true })).toBeInTheDocument();
  });

  it("keeps only the title and the port glyphs below 60 % zoom", async () => {
    renderCanvas(undefined, { path: "/?zoom=0.5&x=0&y=0" });
    await waitFor(() => expect(nodeOf("Class filter")).toHaveClass("wf-node--compact"));
    // The texts stay in the page for assistive technology; the stylesheet hides them.
    expect(nodeOf("Class filter").querySelector(".wf-node__title")).toBeVisible();
    expect(nodeOf("Class filter").querySelectorAll(".wf-glyph").length).toBeGreaterThan(0);
  });

  it("shows the full node at 60 % zoom and above", async () => {
    renderCanvas(undefined, { path: "/?zoom=0.6&x=0&y=0" });
    await screen.findByText("NMS", { selector: ".wf-node__title" });
    expect(nodeOf("NMS")).not.toHaveClass("wf-node--compact");
  });

  it("marks the selected block", async () => {
    renderCanvas();
    await screen.findByText("NMS", { selector: ".wf-node__title" });
    fireEvent.click(nodeOf("NMS"));
    expect(nodeOf("NMS")).toHaveClass("wf-node--selected");
    expect(nodeOf("Class filter")).not.toHaveClass("wf-node--selected");
  });

  it("shows the full title in a tooltip instead of a native title", async () => {
    renderCanvas(workflowDocument([node("a", "nms@1", { ui: { label: "Merge the overlapping boxes of every camera" } })]));
    const title = await screen.findByText("Merge the overlapping boxes of every camera", { selector: ".wf-node__title" });
    expect(title).not.toHaveAttribute("title");
    expect(title.closest("[aria-describedby]")).toHaveAccessibleDescription("Merge the overlapping boxes of every camera");
  });
});
