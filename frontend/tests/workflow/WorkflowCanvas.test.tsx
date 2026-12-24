import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderCanvas } from "../helpers/flow";

/** The canvas widget. */
const canvas = () => screen.getByRole("application", { name: "Workflow canvas" });

/** The zoom shown by the floating control. */
const zoomText = () => screen.getByRole("group", { name: "Zoom" }).querySelector(".wf-zoom__value")?.textContent;

describe("WorkflowCanvas", () => {
  it("is one named canvas widget with its blocks in run order", async () => {
    renderCanvas();
    await screen.findByText("NMS", { selector: ".wf-node__title" });
    expect(screen.getAllByRole("application")).toHaveLength(1);
    expect(canvas()).toHaveAttribute("aria-roledescription", "workflow canvas");
    expect(canvas()).toHaveAttribute("data-wf-region", "canvas");
    const order = screen.getAllByRole("group", { hidden: true }).flatMap((group) => group.getAttribute("aria-label") ?? []);
    expect(order).toEqual(["Class filter", "Score and size filter", "NMS", "Zoom"]);
  });

  it("hides the React Flow attribution (credited in the app menu)", async () => {
    renderCanvas();
    await screen.findByText("NMS", { selector: ".wf-node__title" });
    expect(document.querySelector(".react-flow__attribution")).toBeNull();
  });

  it("shows the keyboard help on its first focus only", async () => {
    renderCanvas();
    await screen.findByText("NMS", { selector: ".wf-node__title" });
    const help = screen.getByText(/Tab moves through the blocks/);
    expect(canvas()).toHaveAccessibleDescription(help.textContent);
    expect(help).toHaveClass("visually-hidden");
    fireEvent.focus(canvas());
    expect(help).toHaveClass("wf-canvas__hint");
    fireEvent.blur(canvas());
    fireEvent.focus(canvas());
    expect(help).toHaveClass("visually-hidden");
  });

  it("opens at the view of the URL and zooms with the keyboard", async () => {
    renderCanvas(undefined, { path: "/?zoom=1.5&x=100&y=50" });
    await screen.findByText("NMS", { selector: ".wf-node__title" });
    await waitFor(() => expect(zoomText()).toBe("150%"));
    fireEvent.keyDown(canvas(), { key: "0" });
    await waitFor(() => expect(zoomText()).toBe("100%"));
    fireEvent.keyDown(canvas(), { key: "+" });
    await waitFor(() => expect(zoomText()).not.toBe("100%"));
    fireEvent.keyDown(canvas(), { key: "-" });
    await waitFor(() => expect(zoomText()).toBe("100%"));
    fireEvent.keyDown(canvas(), { key: "1" });
    expect(zoomText()).toMatch(/%$/);
  });

  it("pans with the arrows and walks the ports of a block", async () => {
    const { container } = renderCanvas(undefined, { path: "/?zoom=1&x=400&y=300" });
    await screen.findByText("NMS", { selector: ".wf-node__title" });
    const viewport = () => {
      const [x = "0", y = "0"] = /translate\(([-\d.]+)px(?:, ([-\d.]+)px)?\)/.exec(container.querySelector<HTMLElement>(".react-flow__viewport")?.style.transform ?? "")?.slice(1) ?? [];
      return [Number(x), Number(y)];
    };
    await waitFor(() => expect(viewport()).toEqual([0, 0]));
    fireEvent.keyDown(canvas(), { key: "ArrowLeft" });
    await waitFor(() => expect(viewport()).toEqual([40, 0]));
    const block = screen.getByRole("group", { name: "NMS", hidden: true });
    block.focus();
    fireEvent.keyDown(block, { key: "ArrowRight" });
    expect(document.activeElement).toHaveTextContent("detections");
    expect(viewport()).toEqual([40, 0]);
  });
});
