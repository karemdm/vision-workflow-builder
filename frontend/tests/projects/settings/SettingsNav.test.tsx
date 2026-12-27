import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { SettingsNav } from "../../../src/projects/settings/SettingsNav";
import { renderInRouter } from "../../helpers/render";

describe("SettingsNav", () => {
  it("lists the five sections and marks the current one", () => {
    renderInRouter(<SettingsNav current="models" onChoose={vi.fn()} />);
    expect(screen.getAllByRole("link").map((link) => link.textContent)).toEqual(["General", "Classes", "Models", "Storage", "Danger zone"]);
    expect(screen.getByRole("link", { name: "Models" })).toHaveAttribute("aria-current", "location");
    expect(screen.getByRole("link", { name: "General" })).not.toHaveAttribute("aria-current");
  });

  it("sets the URL hash of a section and reports the choice", async () => {
    const onChoose = vi.fn();
    const { router } = renderInRouter(<SettingsNav current="general" onChoose={onChoose} />, { path: "/p/p1/settings" });
    await userEvent.click(screen.getByRole("link", { name: "Classes" }));
    expect(router.state.location.hash).toBe("#classes");
    expect(onChoose).toHaveBeenCalledWith("classes");
  });
});
