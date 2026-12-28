import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { StepList } from "../../../src/inference-graph/sample/StepList";
import type { Step } from "../../../src/inference-graph/sample/sampleSteps";
import { renderWithProviders } from "../../helpers/render";

const TITLES = { f: "Class filter", s: "Score filter", n: "NMS" };

/**
 * Builds a step.
 * @param node - Node id.
 * @param overrides - What the test is about.
 * @returns The step.
 */
const step = (node: string, overrides: Partial<Step> = {}): Step => ({ node, status: "ran", seconds: null, skippedBy: null, count: null, ...overrides });

describe("StepList", () => {
  it("writes each block's name, status word, outputs and time in run order", () => {
    renderWithProviders(<StepList steps={[step("f", { seconds: 0.003, count: 14 }), step("s", { status: "cached" })]} titles={TITLES} failedNode={null} onSelect={vi.fn()} />);
    const items = within(screen.getByRole("list", { name: "Blocks in run order" })).getAllByRole("listitem");
    expect(items.map((item) => item.textContent)).toEqual(["Class filterRan14 outputs · 3 ms", "Score filterCached"]);
  });

  it("says which gate skipped a block and after which block the others did not run", () => {
    const steps = [step("f", { status: "skipped", skippedBy: "s", seconds: 0.001, count: 2 }), step("s", { status: "failed" }), step("n", { status: "notRun" }), step("x", { status: null })];
    renderWithProviders(<StepList steps={steps} titles={TITLES} failedNode="s" onSelect={vi.fn()} />);
    expect(screen.getByRole("button", { name: /^Class filter/ })).toHaveTextContent("Class filterSkippedby Score filter");
    expect(screen.getByRole("button", { name: /^NMS/ })).toHaveTextContent("NMSNot runafter Score filter failed");
    expect(screen.getByRole("button", { name: "x" }).closest("li")).toHaveClass("wf-step");
    expect(screen.getByRole("button", { name: /^Score filter/ }).closest("li")).toHaveClass("wf-step--failed");
  });

  it("selects the block that is clicked", () => {
    const onSelect = vi.fn();
    renderWithProviders(<StepList steps={[step("n")]} titles={TITLES} failedNode={null} onSelect={onSelect} />);
    fireEvent.click(screen.getByRole("button", { name: /NMS/ }));
    expect(onSelect).toHaveBeenCalledWith("n");
  });
});
