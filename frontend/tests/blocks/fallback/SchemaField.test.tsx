import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SchemaField } from "../../../src/blocks/fallback/SchemaField";
import type { SchemaField as Field } from "../../../src/blocks/fallback/schemaFields";
import { renderWithProviders } from "../../helpers/render";

const base: Field = { name: "n", title: "Count", kind: "integer", nullable: false, default: undefined, options: [] };

function show(field: Partial<Field>, value?: unknown, language: "en" | "pt" = "en") {
  const onValue = vi.fn();
  renderWithProviders(<SchemaField field={{ ...base, ...field }} label="Count" value={value} onValue={onValue} />, { language });
  return onValue;
}

describe("SchemaField", () => {
  it("sends a valid integer and refuses one outside the bounds", () => {
    const onValue = show({ minimum: 1, maximum: 10 }, 5);
    const input = screen.getByLabelText("Count");
    expect(input).toHaveValue("5");
    fireEvent.change(input, { target: { value: "7" } });
    expect(onValue).toHaveBeenLastCalledWith(7);
    fireEvent.change(input, { target: { value: "11" } });
    expect(screen.getByText("Enter a value within the allowed range (≥ 1, ≤ 10).")).toBeInTheDocument();
    fireEvent.change(input, { target: { value: "2.5" } });
    expect(screen.getByText("Enter a whole number.")).toBeInTheDocument();
    fireEvent.change(input, { target: { value: "abc" } });
    expect(screen.getByText("Enter a number.")).toBeInTheDocument();
    expect(onValue).toHaveBeenCalledTimes(1);
  });

  it("empties a nullable number to null and demands a value otherwise", () => {
    const onValue = show({ nullable: true, kind: "number" }, 3);
    fireEvent.change(screen.getByLabelText("Count"), { target: { value: "" } });
    expect(onValue).toHaveBeenCalledWith(null);
  });

  it("demands a value for a required number", () => {
    const onValue = show({}, 3, "pt");
    fireEvent.change(screen.getByLabelText("Count"), { target: { value: "" } });
    expect(screen.getByText("Informe um valor.")).toBeInTheDocument();
    expect(onValue).not.toHaveBeenCalled();
  });

  it("edits a string, turning an emptied nullable one into null", () => {
    const onValue = show({ kind: "string", nullable: true }, "a");
    fireEvent.change(screen.getByLabelText("Count"), { target: { value: "" } });
    expect(onValue).toHaveBeenCalledWith(null);
    fireEvent.change(screen.getByLabelText("Count"), { target: { value: "b" } });
    expect(onValue).toHaveBeenLastCalledWith("b");
  });

  it("toggles a boolean", () => {
    const onValue = show({ kind: "boolean" }, false);
    fireEvent.click(screen.getByLabelText("Count"));
    expect(onValue).toHaveBeenCalledWith(true);
  });

  it("picks an enum option, with a None entry when nullable", () => {
    const onValue = show({ kind: "enum", options: ["a", "b"], nullable: true }, "a");
    expect(screen.getByRole("option", { name: "None" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Count"), { target: { value: "b" } });
    expect(onValue).toHaveBeenLastCalledWith("b");
    fireEvent.change(screen.getByLabelText("Count"), { target: { value: "" } });
    expect(onValue).toHaveBeenLastCalledWith(null);
  });

  it("shows a read-only note for a kind it cannot edit", () => {
    show({ kind: "unsupported" });
    expect(screen.getByText("This parameter cannot be edited here yet.")).toBeInTheDocument();
  });
});
