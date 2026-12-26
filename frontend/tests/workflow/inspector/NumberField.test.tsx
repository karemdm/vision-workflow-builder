import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { currentEditor, installInspectorApi, renderInspector } from "../../helpers/inspector";
import { node, workflowDocument } from "../../helpers/workflow";

const slice = () => workflowDocument([node("s", "slice@1")]);
const params = () => currentEditor().document.nodes[0]?.params;

describe("NumberField", () => {
  it("commits a typed value on Enter as one undo step, and reads a comma as the decimal separator", async () => {
    installInspectorApi();
    const user = userEvent.setup();
    renderInspector(slice());
    const overlap = screen.getByRole("textbox", { name: "Overlap" });
    expect(overlap).toHaveValue("0.2");
    expect(overlap).toHaveAttribute("inputmode", "decimal");
    await user.clear(overlap);
    await user.type(overlap, "0,35{Enter}");
    expect(params()).toEqual({ overlap_ratio: 0.35 });
    expect(currentEditor().undoAction?.kind).toBe("changeParam");
  });

  it("shows a parse error at once, keeps the last good value, and says so when the field is left", async () => {
    installInspectorApi();
    const user = userEvent.setup();
    renderInspector(slice());
    const tile = screen.getByRole("textbox", { name: /Tile size/ });
    expect(tile).toHaveAttribute("inputmode", "numeric");
    await user.clear(tile);
    await user.type(tile, "12.5");
    expect(tile).toHaveAttribute("aria-invalid", "true");
    expect(tile).toHaveAccessibleDescription(/Enter a whole number\./);
    await user.tab();
    expect(tile).toHaveValue("640");
    expect(params()).toEqual({});
    expect(currentEditor().announcement).toBe("Tile size was not changed: Enter a whole number.");
  });

  it("refuses an empty value of a field that is not optional, naming the default", async () => {
    installInspectorApi();
    const user = userEvent.setup();
    renderInspector(slice());
    const tile = screen.getByRole("textbox", { name: /Tile size/ });
    await user.clear(tile);
    expect(tile).toHaveAccessibleDescription(/Enter a value\. The default is 640\./);
    await user.keyboard("{Escape}");
    expect(tile).toHaveValue("640");
    expect(tile).not.toHaveAttribute("aria-invalid");
  });

  it("steps with the arrows and the buttons, ten steps with Shift, all of one visit as one undo step", async () => {
    installInspectorApi();
    const user = userEvent.setup();
    renderInspector(slice());
    const tile = screen.getByRole("textbox", { name: /Tile size/ });
    await user.click(tile);
    await user.keyboard("{ArrowUp}{ArrowUp}");
    expect(params()).toEqual({ tile_size: 704 });
    await user.keyboard("{Shift>}{ArrowDown}{/Shift}");
    expect(params()).toEqual({ tile_size: 384 });
    await user.click(screen.getByRole("button", { name: "Increase Tile size" }));
    expect(params()).toEqual({ tile_size: 416 });
    expect(tile).toHaveFocus();
    act(() => currentEditor().undo());
    expect(params()).toEqual({});
  });

});

describe("NumberField units, undo and lock", () => {
  it("shows the unit glyph to the eye and the unit name to screen readers", () => {
    installInspectorApi();
    renderInspector(slice());
    expect(screen.getByText("px")).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByRole("textbox", { name: "Tile size, pixels" })).toBeInTheDocument();
  });

  it("undoes the last step with Ctrl+Z when nothing is typed", async () => {
    installInspectorApi();
    const user = userEvent.setup();
    renderInspector(workflowDocument([node("s", "slice@1", { params: { tile_size: 320 } })]));
    const tile = screen.getByRole("textbox", { name: /Tile size/ });
    await user.click(tile);
    await user.keyboard("{ArrowUp}");
    await user.keyboard("{Control>}z{/Control}");
    expect(params()).toEqual({ tile_size: 320 });
  });

  it("is read-only while locked: no stepper, typing and arrows announce why", async () => {
    installInspectorApi();
    const user = userEvent.setup();
    renderInspector(slice(), { lock: "draft" });
    const tile = screen.getByRole("textbox", { name: /Tile size/ });
    expect(tile).toHaveAttribute("readonly");
    expect(screen.queryByRole("button", { name: "Increase Tile size" })).not.toBeInTheDocument();
    await user.click(tile);
    await user.keyboard("{ArrowUp}");
    expect(params()).toEqual({});
    expect(currentEditor().announcement).not.toBe("");
  });
});
