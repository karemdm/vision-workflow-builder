import { screen } from "@testing-library/react";
import { CircleCheck } from "lucide-react";
import { describe, expect, it } from "vitest";
import { StatusChip } from "../../../src/common/status/StatusChip";
import { renderWithProviders } from "../../helpers/render";

describe("StatusChip", () => {
  it("shows a hidden icon next to the word, on the colours of its token", () => {
    const { container } = renderWithProviders(<StatusChip token="up-to-date" icon={CircleCheck} label="Up to date" />);
    const chip = screen.getByText("Up to date").parentElement;
    expect(chip).toHaveClass("status-chip", "status-chip--up-to-date");
    expect(chip).not.toHaveAttribute("title");
    expect(container.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    expect(container.querySelector(".status-chip__icon--spin")).toBeNull();
  });

  it("turns its icon and describes itself on hover when asked", () => {
    const { container } = renderWithProviders(<StatusChip token="running" icon={CircleCheck} label="Running" description="2 of 5" spinning />);
    expect(screen.getByText("Running").parentElement).toHaveAttribute("title", "2 of 5");
    expect(container.querySelector(".status-chip__icon--spin")).not.toBeNull();
  });
});
