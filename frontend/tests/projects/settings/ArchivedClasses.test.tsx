import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ArchivedClasses } from "../../../src/projects/settings/ArchivedClasses";
import { renderWithProviders } from "../../helpers/render";
import { projectClass } from "../../helpers/projects";

describe("ArchivedClasses", () => {
  it("shows nothing without archived classes", () => {
    renderWithProviders(<ArchivedClasses classes={[]} onRestore={vi.fn()} />);
    expect(screen.queryByRole("heading")).not.toBeInTheDocument();
  });

  it("restores a class", async () => {
    const old = projectClass({ id: "z", name: "old", archived: true });
    const onRestore = vi.fn();
    renderWithProviders(<ArchivedClasses classes={[old]} onRestore={onRestore} />);
    expect(screen.getByRole("heading", { name: "Archived classes" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Restore" }));
    expect(onRestore).toHaveBeenCalledWith(old);
  });
});
