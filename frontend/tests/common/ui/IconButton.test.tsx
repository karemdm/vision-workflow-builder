import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { X } from "lucide-react";
import { describe, expect, it, vi } from "vitest";
import { IconButton } from "../../../src/common/ui/IconButton";

describe("IconButton", () => {
  it("uses the label as accessible name and tooltip", async () => {
    const onClick = vi.fn();
    render(<IconButton label="Close" icon={X} onClick={onClick} />);
    const button = screen.getByRole("button", { name: "Close" });
    expect(button).toHaveAttribute("type", "button");
    await userEvent.hover(button);
    expect(screen.getByRole("tooltip")).toHaveTextContent("Close");
    await userEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("can skip the tooltip and add an adornment", () => {
    render(<IconButton label="Close" icon={X} showTooltip={false} className="x" adornment={<span>3</span>} />);
    expect(screen.queryByRole("tooltip", { hidden: true })).toBeNull();
    expect(screen.getByRole("button", { name: "Close" })).toHaveClass("icon-btn", "x");
    expect(screen.getByText("3")).toBeInTheDocument();
  });
});
