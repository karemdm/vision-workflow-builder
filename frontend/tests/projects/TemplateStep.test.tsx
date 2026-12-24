import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TemplateStep } from "../../src/projects/TemplateStep";
import { renderWithProviders } from "../helpers/render";

describe("TemplateStep", () => {
  it("offers the eight templates as one radio group with the hint for newcomers", () => {
    renderWithProviders(<TemplateStep selected={null} onSelect={vi.fn()} />);
    expect(screen.getAllByRole("radio")).toHaveLength(8);
    expect(screen.getByRole("group", { name: /Not sure\? Pick “Detect objects”/ })).toBeInTheDocument();
  });

  it("marks the chosen one and reports a new choice", async () => {
    const onSelect = vi.fn();
    renderWithProviders(<TemplateStep selected="semantic" onSelect={onSelect} />);
    expect(screen.getByRole("radio", { name: "Semantic segmentation" })).toBeChecked();
    await userEvent.click(screen.getByRole("radio", { name: "Blank canvas" }));
    expect(onSelect).toHaveBeenCalledWith("blank");
  });
});
