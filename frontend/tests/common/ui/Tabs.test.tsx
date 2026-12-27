import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Tabs } from "../../../src/common/ui/Tabs";
import { renderInRouter } from "../../helpers/render";

describe("Tabs", () => {
  it("renders links and marks the current tab", () => {
    renderInRouter(
      <Tabs
        label="Views"
        items={[
          { id: "a", label: "Alpha", to: "/a", current: true },
          { id: "b", label: "Beta", to: { search: "?tab=b" }, current: false },
        ]}
      />,
      { path: "/a" },
    );
    expect(screen.getByRole("navigation", { name: "Views" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Alpha" })).toHaveAttribute("aria-current", "page");
    const beta = screen.getByRole("link", { name: "Beta" });
    expect(beta).not.toHaveAttribute("aria-current");
    expect(beta).toHaveAttribute("href", "/a?tab=b");
  });
});
