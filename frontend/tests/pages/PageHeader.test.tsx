import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PageHeader } from "../../src/pages/PageHeader";
import { renderWithProviders } from "../helpers/render";

describe("PageHeader", () => {
  it("shows title and purpose and sets the document title", () => {
    renderWithProviders(<PageHeader title="Data" purpose="All items." />);
    expect(screen.getByRole("heading", { level: 1, name: "Data" })).toBeInTheDocument();
    expect(screen.getByText("All items.")).toBeInTheDocument();
    expect(document.title).toBe("Data · Vision Workflow Builder");
  });
});
