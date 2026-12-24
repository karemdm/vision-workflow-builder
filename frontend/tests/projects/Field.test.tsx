import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Field } from "../../src/projects/Field";
import { renderWithProviders } from "../helpers/render";

describe("Field", () => {
  it("labels the input and sends what is typed", async () => {
    const onChange = vi.fn();
    renderWithProviders(<Field label="Name" value="" onChange={onChange} />);
    await userEvent.type(screen.getByLabelText("Name"), "a");
    expect(onChange).toHaveBeenCalledWith("a");
  });

  it("ties the hint and the error to the input and announces the error", () => {
    renderWithProviders(<Field label="Name" value="" onChange={vi.fn()} hint="Short" error="Too short" />);
    const input = screen.getByLabelText("Name");
    expect(input).toHaveAccessibleDescription("Short Too short");
    expect(input).toBeInvalid();
    expect(screen.getByRole("alert")).toHaveTextContent("Too short");
  });

  it("can be a textarea", () => {
    renderWithProviders(<Field label="About" value="x" onChange={vi.fn()} multiline />);
    expect(screen.getByLabelText("About").tagName).toBe("TEXTAREA");
  });
});
