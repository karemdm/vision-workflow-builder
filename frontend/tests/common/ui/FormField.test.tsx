import { useState, type ReactNode } from "react";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { FormField } from "../../../src/common/ui/FormField";
import { renderWithProviders } from "../../helpers/render";

/** A field that keeps its own value. */
function Harness({ error, hint }: { error?: string; hint?: string }): ReactNode {
  const [value, setValue] = useState("");
  return <FormField label="Path" value={value} onValueChange={setValue} error={error} hint={hint} />;
}

describe("FormField", () => {
  it("reports typed text", async () => {
    renderWithProviders(<Harness />);
    await userEvent.type(screen.getByLabelText("Path"), "abc");
    expect(screen.getByLabelText("Path")).toHaveValue("abc");
  });

  it("links the hint and the error to the input and marks it invalid", () => {
    renderWithProviders(<Harness hint="Absolute path" error="Required" />);
    const input = screen.getByLabelText("Path");
    expect(input).toBeInvalid();
    expect(input).toHaveAccessibleDescription("Absolute path Required");
  });

  it("is valid and undescribed without hint or error", () => {
    renderWithProviders(<Harness />);
    const input = screen.getByLabelText("Path");
    expect(input).toBeValid();
    expect(input).not.toHaveAttribute("aria-describedby");
  });
});
