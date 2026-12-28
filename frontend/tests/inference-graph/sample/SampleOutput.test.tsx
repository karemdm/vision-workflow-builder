import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { SampleOutput } from "../../../src/inference-graph/sample/SampleOutput";
import { renderWithProviders } from "../../helpers/render";
import { SAMPLE, sampleResult } from "../../helpers/sample";

describe("SampleOutput", () => {
  it("shows the Output block's overlay with the number of regions", () => {
    renderWithProviders(<SampleOutput item={SAMPLE} result={sampleResult({}, { overlay: "/api/v1/predictions/t1/results/i1/overlay.png" })} />);
    expect(screen.getByRole("img", { name: "street_041.jpg with what the workflow found drawn on it" })).toHaveAttribute("src", "/api/v1/predictions/t1/results/i1/overlay.png");
    expect(screen.getByText("3 regions found")).toBeInTheDocument();
  });

  it("shows the image itself and a hint without an Output block", () => {
    renderWithProviders(<SampleOutput item={SAMPLE} result={sampleResult()} />);
    expect(screen.getByRole("img", { name: "street_041.jpg" })).toHaveAttribute("src", "/api/v1/items/i1/image");
    expect(screen.getByText("Add an Output block to see the regions drawn on the image.")).toBeInTheDocument();
  });
});
