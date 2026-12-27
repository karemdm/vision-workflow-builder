import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderCanvas } from "../../helpers/flow";
import { node, workflowDocument } from "../../helpers/workflow";

/** The drawn node of a title. */
function nodeOf(title: string): HTMLElement {
  const found = screen.getByText(title, { selector: ".wf-node__title" }).closest<HTMLElement>(".wf-node");
  if (found === null) {
    throw new Error(`no node ${title}`);
  }
  return found;
}

describe("NodeShell", () => {
  it("puts the editor's body in the body slot, between the head and the ports", async () => {
    renderCanvas();
    await screen.findByText("NMS", { selector: ".wf-node__title" });
    const parts = [...nodeOf("NMS").children].map((child) => child.className);
    expect(parts).toEqual(["wf-node__head", "wf-node__body", "wf-node__ports"]);
    expect(nodeOf("NMS").querySelector(".wf-node__body > .wf-node__meta")).not.toBeNull();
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
