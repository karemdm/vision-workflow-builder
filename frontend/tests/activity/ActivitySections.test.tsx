import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ActivitySections } from "../../src/activity/ActivitySections";
import { EMPTY_ACTIVITY } from "../../src/activity/activity";
import { renderWithProviders } from "../helpers/render";

describe("ActivitySections", () => {
  it("shows the four sections with empty states", () => {
    renderWithProviders(<ActivitySections counts={EMPTY_ACTIVITY} headingLevel={2} />);
    for (const name of ["Running", "Waiting", "Done", "Interrupted"]) {
      expect(screen.getByRole("heading", { level: 2, name: new RegExp(name) })).toBeInTheDocument();
      expect(screen.getByRole("region", { name: new RegExp(name) })).toBeInTheDocument();
    }
    expect(screen.getByText(/Nothing is running/)).toBeInTheDocument();
  });

  it("uses level-3 headings and hides the empty state of a non-empty section", () => {
    renderWithProviders(<ActivitySections counts={{ ...EMPTY_ACTIVITY, running: 2 }} headingLevel={3} />);
    expect(screen.getByRole("heading", { level: 3, name: "Running (2)" })).toBeInTheDocument();
    expect(screen.queryByText(/Nothing is running/)).toBeNull();
  });

  it("speaks Portuguese", () => {
    renderWithProviders(<ActivitySections counts={EMPTY_ACTIVITY} headingLevel={2} />, { language: "pt" });
    expect(screen.getByRole("heading", { name: /Em execução/ })).toBeInTheDocument();
  });
});
