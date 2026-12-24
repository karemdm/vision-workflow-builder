import { fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { AppMenu } from "../../src/layout/AppMenu";
import { renderInRouter } from "../helpers/render";

/** Opens the menu and returns its trigger. */
async function openMenu(): Promise<HTMLElement> {
  const trigger = screen.getByRole("button", { name: "App menu" });
  await userEvent.click(trigger);
  return trigger;
}

describe("AppMenu", () => {
  it("opens and closes with Esc, returning focus", async () => {
    renderInRouter(<AppMenu />);
    expect(screen.getByRole("tooltip", { hidden: true })).toHaveClass("tooltip--bottom-end");
    const trigger = await openMenu();
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    screen.getByRole("radio", { name: "Dark" }).focus();
    await userEvent.keyboard("{Escape}");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(trigger).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
  });

  it("closes when focus moves outside the menu", async () => {
    renderInRouter(
      <>
        <AppMenu />
        <button type="button">Outside</button>
      </>,
    );
    const trigger = await openMenu();
    const outside = screen.getByRole("button", { name: "Outside" });
    await userEvent.tab();
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    for (let step = 0; step < 12 && document.activeElement !== outside; step += 1) {
      await userEvent.tab();
    }
    expect(outside).toHaveFocus();
    expect(trigger).toHaveAttribute("aria-expanded", "false");
  });

  it("changes theme, contrast and language", async () => {
    renderInRouter(<AppMenu />);
    await openMenu();
    expect(screen.getByRole("radio", { name: "System" })).toBeChecked();
    await userEvent.click(screen.getByRole("radio", { name: "Dark" }));
    expect(document.documentElement.dataset.theme).toBe("dark");
    await userEvent.click(screen.getByRole("checkbox", { name: "High contrast" }));
    expect(document.documentElement.dataset.contrast).toBe("more");
    await userEvent.click(screen.getByRole("checkbox", { name: "High contrast" }));
    expect(document.documentElement.dataset.contrast).toBeUndefined();
    const select = screen.getByRole("combobox", { name: "Language" });
    fireEvent.change(select, { target: { value: "xx" } });
    expect(select).toHaveValue("en");
    await userEvent.selectOptions(select, "pt");
    expect(screen.getByRole("combobox", { name: "Idioma" })).toHaveValue("pt");
  });

  it("credits the canvas library", async () => {
    renderInRouter(<AppMenu />);
    await openMenu();
    expect(screen.getByText("Canvas: React Flow (MIT)")).toBeInTheDocument();
  });

  it("links to App settings and System health and closes", async () => {
    const { router } = renderInRouter(<AppMenu />);
    const trigger = await openMenu();
    await userEvent.click(screen.getByRole("link", { name: "System health" }));
    expect(router.state.location.pathname).toBe("/settings/health");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    await openMenu();
    await userEvent.click(screen.getByRole("link", { name: "App settings" }));
    expect(router.state.location.pathname).toBe("/settings");
  });

  it("help says it arrives later and an outside click closes", async () => {
    renderInRouter(<AppMenu />);
    const trigger = await openMenu();
    await userEvent.click(screen.getByRole("button", { name: "Help" }));
    expect(screen.getByRole("status")).toHaveTextContent("This arrives in a later phase.");
    fireEvent.pointerDown(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    fireEvent.pointerDown(document.body);
    expect(trigger).toHaveAttribute("aria-expanded", "false");
  });
});
