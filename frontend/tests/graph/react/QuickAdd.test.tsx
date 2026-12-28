import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { QuickAdd, keepInList, type QuickAddProps } from "../../../src/graph/react/QuickAdd";
import { createI18n } from "../../../src/i18n/i18n";
import { quickAddGroups } from "../../../src/inference-graph/blockCatalog";
import type { BlockType } from "../../../src/inference-graph/workflowApi";
import { renderWithProviders } from "../../helpers/render";
import { CATALOG, block } from "../../helpers/workflow";

const en = createI18n("en").t;

/** Renders quick add over a block catalog, as the workflow editor builds its results. */
function renderQuickAdd(props: Partial<QuickAddProps> & { blocks?: BlockType[]; full?: ReadonlyMap<string, number> } = {}) {
  const { blocks = CATALOG, full, ...rest } = props;
  const onAdd = vi.fn();
  renderWithProviders(<QuickAdd search={(query) => quickAddGroups(blocks, query, en, full)} onAdd={onAdd} {...rest} />);
  return onAdd;
}

/** The search combobox. */
const search = () => screen.getByRole("combobox", { name: "Search blocks" });

/** The name of the active result, read from the combobox. */
const activeName = () => {
  const id = search().getAttribute("aria-activedescendant") ?? "";
  return document.getElementById(id)?.querySelector(".wf-palette__name")?.textContent;
};

describe("QuickAdd", () => {
  it("is a combobox whose arrows move through the results, grouped by category, and Enter adds the active one", () => {
    const onAdd = renderQuickAdd();
    search().focus();
    expect(search()).toHaveAttribute("aria-controls", screen.getByRole("listbox", { name: "Blocks" }).id);
    expect(screen.getByRole("group", { name: "Logic" })).toBeInTheDocument();
    expect(screen.getAllByRole("option").map((option) => option.getAttribute("aria-selected"))).toEqual(["true", "false", "false"]);
    expect(activeName()).toBe("Class filter");
    fireEvent.keyDown(search(), { key: "ArrowDown" });
    fireEvent.keyDown(search(), { key: "ArrowDown" });
    expect(activeName()).toBe("Score and size filter");
    fireEvent.keyDown(search(), { key: "ArrowDown" });
    expect(activeName()).toBe("Class filter");
    fireEvent.keyDown(search(), { key: "ArrowUp" });
    fireEvent.keyDown(search(), { key: "Enter" });
    expect(onAdd).toHaveBeenCalledWith(CATALOG[2]?.ref);
    expect(search()).toHaveFocus();
  });

  it("filters as you type, starting again from the first match, and says when nothing matches", () => {
    const onAdd = renderQuickAdd({ after: "NMS" });
    expect(screen.getByText("Add after NMS")).toBeInTheDocument();
    fireEvent.keyDown(search(), { key: "ArrowDown" });
    fireEvent.change(search(), { target: { value: "duplicate" } });
    expect(activeName()).toBe("NMS");
    fireEvent.change(search(), { target: { value: "zebra" } });
    expect(screen.getByText("No block matches “zebra”.")).toHaveAttribute("role", "status");
    expect(search()).toHaveAttribute("aria-expanded", "false");
    expect(search()).not.toHaveAttribute("aria-activedescendant");
    fireEvent.keyDown(search(), { key: "Enter" });
    fireEvent.keyDown(search(), { key: "ArrowDown" });
    expect(onAdd).not.toHaveBeenCalled();
  });

  it("adds a clicked result, and a pointer over a result makes it the active one", () => {
    const onAdd = renderQuickAdd();
    const nms = screen.getByRole("option", { name: "NMS" });
    fireEvent.pointerMove(nms);
    expect(nms).toHaveAttribute("aria-selected", "true");
    fireEvent.click(nms);
    expect(onAdd).toHaveBeenCalledWith(CATALOG[1]?.ref);
  });

  it("disables a block the workflow holds as many of as it may, says why, and starts on the first one it can take", () => {
    const onAdd = renderQuickAdd({ full: new Map([["class_filter@1", 1]]) });
    const option = screen.getByRole("option", { name: "Class filter" });
    expect(option).toHaveAttribute("aria-disabled", "true");
    expect(option).toHaveAccessibleDescription("Keeps or drops the detections of the classes you choose. A workflow can have only one block of this type.");
    expect(activeName()).not.toBe("Class filter");
    fireEvent.click(option);
    expect(onAdd).not.toHaveBeenCalled();
    // Enter on the disabled result hands it to the editor, which refuses it and announces why.
    fireEvent.pointerMove(option);
    fireEvent.keyDown(search(), { key: "Enter" });
    expect(onAdd).toHaveBeenCalledWith("class_filter@1");
  });

  it("shows the whole purpose in the result, with no tooltip, and the GPU reason in its description", () => {
    renderQuickAdd({ blocks: [block({ device: "gpu" })] });
    expect(screen.queryByRole("tooltip", { hidden: true })).toBeNull();
    const option = screen.getByRole("option", { name: "NMS" });
    expect(option).toHaveAccessibleDescription(
      "Removes duplicate boxes of the same object and keeps the one with the highest score. Runs only on a machine with a GPU.",
    );
    expect(option).toHaveTextContent("Needs GPU");
  });
});

describe("keepInList", () => {
  /** An element whose box on screen is from `top` to `bottom`. */
  const boxed = (top: number, bottom: number): HTMLElement => {
    const element = document.createElement("div");
    element.getBoundingClientRect = () => new DOMRect(0, top, 100, bottom - top);
    return element;
  };

  it.each([
    ["above the list", 40, 80, 40],
    ["below the list", 380, 420, 120],
    ["inside the list", 150, 190, 100],
  ])("scrolls only the list to show an option %s", (_where, top, bottom, scrollTop) => {
    const list = boxed(100, 400);
    list.scrollTop = 100;
    keepInList(list, boxed(top, bottom));
    expect(list.scrollTop).toBe(scrollTop);
  });
});
