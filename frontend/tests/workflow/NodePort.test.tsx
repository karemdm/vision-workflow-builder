import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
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
    expect(screen.getByRole("button", { name: "detections output (detections), not connected", hidden: true })).not.toHaveTextContent("optional");
  });
});
