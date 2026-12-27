import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Badge, isStatusTone } from "../../../src/common/ui/Badge";

describe("Badge", () => {
  it("draws an icon next to the word for a status", () => {
    const { container } = render(<Badge tone="danger">Failed</Badge>);
    expect(screen.getByText("Failed")).toBeInTheDocument();
    expect(container.querySelector("svg")).not.toBeNull();
    expect(container.firstElementChild).toHaveClass("badge--danger");
  });

  it("has no icon for neutral and count badges", () => {
    const { container } = render(<Badge>tag</Badge>);
    expect(container.querySelector("svg")).toBeNull();
    expect(container.firstElementChild).toHaveClass("badge--neutral");
  });

  it("can be hidden from assistive technology", () => {
    const { container } = render(
      <Badge tone="count" decorative>
        3
      </Badge>,
    );
    expect(container.firstElementChild).toHaveAttribute("aria-hidden", "true");
  });

  it("tells status tones apart", () => {
    expect(isStatusTone("success")).toBe(true);
    expect(isStatusTone("count")).toBe(false);
  });
});
