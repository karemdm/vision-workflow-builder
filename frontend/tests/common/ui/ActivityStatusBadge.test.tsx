import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ActivityStatusBadge } from "../../../src/common/ui/ActivityStatusBadge";
import { renderWithProviders } from "../../helpers/render";

describe("ActivityStatusBadge", () => {
  it("says the status in words", () => {
    renderWithProviders(<ActivityStatusBadge status="failed" />);
    expect(screen.getByText("Failed")).toBeInTheDocument();
  });
});
