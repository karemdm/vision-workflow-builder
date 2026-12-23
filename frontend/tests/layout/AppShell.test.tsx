import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { renderPage } from "../helpers/render";

describe("AppShell", () => {
  it("has a skip link, the top bar and opens the Activity drawer", async () => {
    await renderPage("/");
    expect(screen.getByRole("link", { name: "Skip to content" })).toHaveAttribute("href", "#main");
    expect(screen.getByRole("banner")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /^Activity:/ }));
    expect(screen.getByRole("dialog", { name: "Activity" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("opens the drawer from the phone bottom bar", async () => {
    await renderPage("/p/demo");
    const bottom = screen.getByRole("navigation", { name: "Main sections" });
    await userEvent.click(bottom.querySelectorAll("button")[0] as HTMLElement);
    expect(screen.getByRole("dialog", { name: "Activity" })).toBeInTheDocument();
  });
});
