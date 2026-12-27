import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ActivityStatusBadge } from "../../src/activity/ActivityStatusBadge";
import { renderWithProviders } from "../helpers/render";

describe("ActivityStatusBadge", () => {
  it("says the status in words on the chip of its state token", () => {
    renderWithProviders(<ActivityStatusBadge status="failed" />);
    expect(screen.getByText("Failed").parentElement).toHaveClass("status-chip--failed");
  });
});
