import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { installFakeApi, page, statusesOf } from "../helpers/api";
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
    installFakeApi((request) => (/\/(classes|models)$/.test(request.url.pathname) ? [] : page([])));
    await renderPage("/p/demo/settings");
    const bottom = screen.getByRole("navigation", { name: "Main sections" });
    await userEvent.click(bottom.querySelectorAll("button")[0] as HTMLElement);
    expect(screen.getByRole("dialog", { name: "Activity" })).toBeInTheDocument();
  });

  it.each([
    ["en", "Activity"],
    ["pt", "Atividades"],
  ] as const)("on navigation focuses the new heading and sets the title (%s)", async (language, title) => {
    const { router } = await renderPage("/", { language });
    await act(() => router.navigate("/activity"));
    const heading = await screen.findByRole("heading", { level: 1, name: title });
    expect(heading).toHaveFocus();
    expect(document.title).toBe(`${title} · Vision Workflow Builder`);
  });

  it("closes the Activity drawer when the route changes", async () => {
    const { router } = await renderPage("/");
    await userEvent.click(screen.getByRole("button", { name: /^Activity:/ }));
    expect(screen.getByRole("dialog", { name: "Activity" })).toBeInTheDocument();
    await act(() => router.navigate("/settings"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("badges the activities that need attention, not the finished ones", async () => {
    installFakeApi((request) => page([], { total: statusesOf(request)[0] === "done" ? 9 : 1 }));
    await renderPage("/");
    expect(await screen.findByRole("button", { name: "Activity: 3 activities need attention" })).toBeInTheDocument();
  });
});
