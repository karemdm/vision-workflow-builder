import { fireEvent } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { RegionOverlay, type RegionOverlayProps } from "../../../../src/blocks/predict/results/RegionOverlay";
import { scoreFormat } from "../../../../src/blocks/predict/results/regionText";
import { renderWithProviders } from "../../../helpers/render";
import { region } from "../../../helpers/runDetail";

const REGIONS = [region(), region({ region_id: "r-2", class_id: "c2", score: 0.3, labels: [] }), region({ region_id: "r-3", source: "semantic_mask" })];

/** Renders the overlay of three regions on a 640 × 480 image; override what the test is about. */
function renderOverlay(overrides: Partial<RegionOverlayProps> = {}) {
  const props: RegionOverlayProps = {
    regions: REGIONS,
    width: 640,
    height: 480,
    colours: new Map([["c1", "#ffd400"]]),
    score: scoreFormat("en"),
    showBoxes: true,
    showLabels: true,
    minScore: 0,
    selected: null,
    hovered: null,
    onSelect: vi.fn(),
    onHover: vi.fn(),
    ...overrides,
  };
  const view = renderWithProviders(<RegionOverlay {...props} />);
  return { props, view };
}

/** The drawn boxes, in drawing order. */
function boxes(): SVGRectElement[] {
  return [...document.querySelectorAll<SVGRectElement>(".predict-region__box")];
}

describe("RegionOverlay", () => {
  it("draws the boxed regions in the image's pixel space, coloured by class, with their captions", () => {
    renderOverlay();
    expect(document.querySelector("svg")).toHaveAttribute("viewBox", "0 0 640 480");
    expect(boxes()).toHaveLength(2);
    expect(boxes()[0]).toHaveAttribute("x", "10");
    expect(boxes()[0]).toHaveAttribute("width", "100");
    expect(boxes()[0]?.style.stroke).toBe("rgb(255, 212, 0)");
    expect([...document.querySelectorAll("text")].map((text) => text.textContent)).toEqual(["vehicle 0.91 › truck 0.84", "vehicle 0.30"]);
  });

  it("leaves out regions under the score filter, and the captions or everything when toggled off", () => {
    const { view, props } = renderOverlay({ minScore: 0.5 });
    expect(boxes()).toHaveLength(1);
    view.rerender(<RegionOverlay {...props} showLabels={false} />);
    expect(document.querySelectorAll("text")).toHaveLength(0);
    view.rerender(<RegionOverlay {...props} showBoxes={false} />);
    expect(document.querySelector("svg")).toBeNull();
  });

  it("draws the selected region last, thicker, and reports clicks and the pointer", () => {
    const { props } = renderOverlay({ selected: 0 });
    const last = boxes()[1] as SVGRectElement;
    expect(last.closest("g")?.textContent).toContain("truck");
    expect(Number(last.getAttribute("stroke-width"))).toBeGreaterThan(Number(boxes()[0]?.getAttribute("stroke-width")));
    fireEvent.click(last);
    expect(props.onSelect).toHaveBeenCalledWith(0);
    fireEvent.pointerEnter(boxes()[0]?.closest("g") as Element);
    expect(props.onHover).toHaveBeenLastCalledWith(1);
    fireEvent.pointerLeave(boxes()[0]?.closest("g") as Element);
    expect(props.onHover).toHaveBeenLastCalledWith(null);
  });
});
