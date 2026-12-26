import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { describedBy, FieldFrame, FieldLabel, fieldIds } from "../../../src/workflow/inspector/FieldFrame";
import { renderWithProviders } from "../../helpers/render";

const ids = fieldIds("f1");

describe("FieldFrame", () => {
  it("makes the field ids and describes the field by the parts shown, in order", () => {
    expect(ids).toEqual({ input: "f1-input", help: "f1-help", hint: "f1-hint", error: "f1-error" });
    expect(describedBy(ids, { help: true, hint: true, error: true })).toBe("f1-help f1-hint f1-error");
    expect(describedBy(ids, { help: false, hint: false, error: true })).toBe("f1-error");
    expect(describedBy(ids, { help: false, hint: false, error: false })).toBeUndefined();
  });

  it("labels the input, reads a changed value as changed, and shows help, hint and error", () => {
    renderWithProviders(
      <FieldFrame ids={ids} name="iou" label={<FieldLabel text="Overlap" changed />} help="How much boxes overlap." hint="= 25 %" error="Too big." flashing>
        <input id={ids.input} />
      </FieldFrame>,
    );
    expect(screen.getByRole("textbox", { name: "Overlap, changed" })).toBeInTheDocument();
    expect(screen.getByText("How much boxes overlap.")).toHaveAttribute("id", "f1-help");
    expect(screen.getByText("= 25 %")).toHaveAttribute("id", "f1-hint");
    expect(screen.getByText("Too big.")).toBeInTheDocument();
    expect(screen.getByText("How much boxes overlap.").closest(".wf-field")).toHaveClass("wf-field--flash");
  });

  it("leaves out empty help, the label and Reset to default when not given", () => {
    renderWithProviders(
      <FieldFrame ids={ids} name="iou" help="" flashing={false}>
        <input aria-label="Overlap" />
      </FieldFrame>,
    );
    expect(screen.getByRole("textbox", { name: "Overlap" })).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(document.querySelector("p")).toBeNull();
  });

  it("resets and moves the focus to the input", async () => {
    const user = userEvent.setup();
    const onReset = vi.fn();
    renderWithProviders(
      <FieldFrame ids={ids} name="iou" label="Overlap" help="" onReset={onReset} flashing={false}>
        <input id={ids.input} />
      </FieldFrame>,
    );
    await user.click(screen.getByRole("button", { name: "Reset to default" }));
    expect(onReset).toHaveBeenCalledOnce();
    expect(screen.getByRole("textbox", { name: "Overlap" })).toHaveFocus();
  });
});
