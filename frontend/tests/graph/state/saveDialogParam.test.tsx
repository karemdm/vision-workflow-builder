import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { commitFocusedField } from "../../../src/graph/state/saveDialogParam";

describe("commitFocusedField", () => {
  it("blurs the field being typed in, so it commits, and gives it the focus back", () => {
    const committed: string[] = [];
    const { container } = render(<input aria-label="name" defaultValue="Crop" onBlur={(event) => committed.push(event.target.value)} />);
    const input = screen.getByRole("textbox", { name: "name" });
    input.focus();
    commitFocusedField(container);
    expect(committed).toEqual(["Crop"]);
    expect(input).toHaveFocus();
  });

  it("leaves a focused control that is not a text field alone", () => {
    const { container } = render(<button type="button" onBlur={() => { throw new Error("blurred"); }}>Go</button>);
    screen.getByRole("button", { name: "Go" }).focus();
    expect(() => commitFocusedField(container)).not.toThrow();
    expect(screen.getByRole("button", { name: "Go" })).toHaveFocus();
  });
});
