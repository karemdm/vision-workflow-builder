import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PortGlyph } from "../../src/workflow/NodePort";
import { renderCanvas } from "../helpers/flow";
import { renderWithProviders } from "../helpers/render";

describe("PortGlyph", () => {
  it.each([
    ["image", "pixels", "circle"],
    ["detections", "regions", "rect"],
    ["classifications", "labels", "polygon"],
    ["scalars", "values", "polygon"],
    ["report", "report", "rect"],
    ["point_cloud", "unknown", "circle"],
  ])("draws %s as a %s %s", (kind, family, shape) => {
    const { container } = renderWithProviders(<PortGlyph kind={kind} connected={false} />);
    const svg = container.querySelector("svg");
    expect(svg).toHaveClass(`wf-glyph--${family}`);
    expect(svg).not.toHaveClass("wf-glyph--connected");
    expect(svg?.firstElementChild?.tagName).toBe(shape);
  });

  it("fills the glyph of a connected port", () => {
    const { container } = renderWithProviders(<PortGlyph kind="image" connected />);
    expect(container.querySelector("svg")).toHaveClass("wf-glyph--connected");
  });
});

describe("NodePort", () => {
  it("names each port with its side, kind and connections, and explains its kind in a tooltip", async () => {
    renderCanvas();
    const connected = await screen.findByRole("button", { name: "detections input (detections), connected to Class filter › detections", hidden: true });
    expect(connected).toHaveAttribute("tabindex", "-1");
    expect(connected).toHaveAccessibleDescription("detections — boxes with class and score. Required.");
    expect(connected.closest(".wf-port")?.querySelector(".react-flow__handle")).toHaveAttribute("data-handleid", "detections");
    const gates = screen.getAllByRole("button", { name: "when input (boolean), not connected", hidden: true });
    expect(gates).toHaveLength(3);
    expect(gates[0]).toHaveTextContent("when (optional)");
    const output = screen.getByRole("button", { name: "detections output (detections), not connected", hidden: true });
    expect(output).not.toHaveTextContent("optional");
    // Tooltips grow away from the nearest canvas edge, so the canvas does not cut them off.
    expect(document.getElementById(connected.getAttribute("aria-describedby") ?? "")).toHaveClass("tooltip--bottom-start");
    expect(document.getElementById(output.getAttribute("aria-describedby") ?? "")).toHaveClass("tooltip--bottom-end");
  });

  it("opens the connect list from a port name when editable, and not while read-only", async () => {
    const openConnect = vi.fn();
    const { unmount } = renderCanvas(undefined, { editable: true, openConnect });
    const port = await screen.findByRole("button", { name: "detections output (detections), not connected", hidden: true });
    expect(port).toHaveAttribute("aria-haspopup", "dialog");
    fireEvent.click(port);
    expect(openConnect).toHaveBeenCalledWith({ node: "n", port: "detections" }, "output");
    unmount();
    renderCanvas();
    const readOnly = await screen.findByRole("button", { name: "detections output (detections), not connected", hidden: true });
    expect(readOnly).not.toHaveAttribute("aria-haspopup");
  });
});
