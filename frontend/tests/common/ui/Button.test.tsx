import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Plus } from "lucide-react";
import { describe, expect, it, vi } from "vitest";
import { Button, ButtonLink, buttonClassName } from "../../../src/common/ui/Button";
import { renderInRouter } from "../../helpers/render";

describe("Button", () => {
  it("builds class names", () => {
    expect(buttonClassName("primary")).toBe("btn btn--primary");
    expect(buttonClassName("ghost", "x")).toBe("btn btn--ghost x");
  });

  it("is a type=button secondary button by default and clicks", async () => {
    const onClick = vi.fn();
    renderInRouter(<Button onClick={onClick}>Go</Button>);
    const button = screen.getByRole("button", { name: "Go" });
    expect(button).toHaveAttribute("type", "button");
    expect(button).toHaveClass("btn--secondary");
    await userEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("renders an icon", () => {
    renderInRouter(
      <Button variant="primary" icon={Plus}>
        Add
      </Button>,
    );
    expect(screen.getByRole("button", { name: "Add" }).querySelector("svg")).not.toBeNull();
  });

  it("renders a link that looks like a button", () => {
    renderInRouter(
      <ButtonLink to="/x" variant="primary" icon={Plus}>
        Open
      </ButtonLink>,
    );
    const link = screen.getByRole("link", { name: "Open" });
    expect(link).toHaveAttribute("href", "/x");
    expect(link).toHaveClass("btn", "btn--primary");
  });

  it("defaults the link to the secondary look", () => {
    renderInRouter(<ButtonLink to="/y">More</ButtonLink>);
    expect(screen.getByRole("link", { name: "More" })).toHaveClass("btn--secondary");
  });
});
