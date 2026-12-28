import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ModelOption } from "../../../src/inference-graph/inspector/ModelOption";
import { catalogClass, model } from "../../helpers/inspector";
import { Providers } from "../../helpers/render";

const PEOPLE = model({ name: "yolo-people", class_names: ["person", "car", "bus", "truck"], head: "end_to_end", input_width: 320, input_height: 320 });

/** Renders one option in a listbox. */
function renderOption(props: Partial<Parameters<typeof ModelOption>[0]> = {}) {
  const onPick = vi.fn();
  render(
    <div role="listbox" aria-label="Models">
      <ModelOption model={PEOPLE} id="o1" selected={false} active={false} repeated={false} catalog={[catalogClass("c1", "Person"), catalogClass("c2", "car")]} onPick={onPick} {...props} />
    </div>,
    { wrapper: Providers },
  );
  return onPick;
}

describe("ModelOption", () => {
  it("shows the name, size, facts, NMS badge, first classes and the match hint, and is described for screen readers", async () => {
    const onPick = renderOption();
    const option = screen.getByRole("option", { name: "yolo-people" });
    expect(option).toHaveAccessibleDescription("4 classes, 320 by 320, 2 kB, NMS in model, 2 of 4 match this project");
    expect(within(option).getByText("4 classes · 320×320")).toBeInTheDocument();
    expect(within(option).getByText("person, car, bus +1 more")).toBeInTheDocument();
    expect(within(option).getByText("NMS in model")).toBeInTheDocument();
    await userEvent.setup().click(option);
    expect(onPick).toHaveBeenCalledWith(PEOPLE);
  });

  it("adds the short hash to a repeated name and marks the chosen option", () => {
    renderOption({ repeated: true, selected: true, model: model() });
    expect(screen.getByRole("option", { name: "yolo-cars (sha 1a2b3c4)" })).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByText("NMS in model")).not.toBeInTheDocument();
  });
});
