import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TemplateCard } from "../../src/projects/TemplateCard";
import { renderWithProviders } from "../helpers/render";

describe("TemplateCard", () => {
  it("is a radio named by the template with its summary and example as description", async () => {
    const onSelect = vi.fn();
    renderWithProviders(<TemplateCard id="cascade" selected={false} onSelect={onSelect} />);
    const radio = screen.getByRole("radio", { name: "Detect, crop and classify" });
    expect(radio).toHaveAccessibleDescription(/Finds objects, crops them.*Example output: each vehicle box/);
    await userEvent.click(radio);
    expect(onSelect).toHaveBeenCalledWith("cascade");
  });

  it("draws the blocks of the template in order", () => {
    renderWithProviders(<TemplateCard id="smallObjects" selected onSelect={vi.fn()} />);
    const blocks = within(screen.getByRole("list", { name: "Blocks of this template" })).getAllByRole("listitem");
    expect(blocks.map((block) => block.textContent)).toEqual(["Image", "Slice", "Detect", "Stitch", "Output"]);
    expect(screen.getByRole("radio")).toBeChecked();
  });

  it("recommends only Detect objects", () => {
    renderWithProviders(
      <>
        <TemplateCard id="detect" selected={false} onSelect={vi.fn()} />
        <TemplateCard id="blank" selected={false} onSelect={vi.fn()} />
      </>,
    );
    expect(screen.getAllByText("Recommended")).toHaveLength(1);
  });
});
