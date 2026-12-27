import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TrashRow } from "../../../src/projects/trash/TrashRow";
import { renderInRouter } from "../../helpers/render";
import { trashed } from "../../helpers/projects";

/** Renders one row inside a list, with the handlers as spies. */
function row(overrides: Parameters<typeof trashed>[0] = {}, restoring = false) {
  const handlers = { onRestore: vi.fn(), onDelete: vi.fn() };
  renderInRouter(
    <ul>
      <TrashRow project={trashed(overrides)} restoring={restoring} {...handlers} />
    </ul>,
  );
  return handlers;
}

describe("TrashRow", () => {
  it("shows the name, the description, the archived badge, the date and the size", () => {
    row({ description: "Cameras on Main St.", archived: true });
    expect(screen.getByText("Old street set")).toBeInTheDocument();
    expect(screen.getByText("Cameras on Main St.")).toBeInTheDocument();
    expect(screen.getByText("Archived")).toBeInTheDocument();
    expect(screen.getByText(/Moved to the trash .*2026.* · 5\.1 GB/)).toBeInTheDocument();
  });

  it("sends the project to the handlers, with buttons named after it", async () => {
    const { onRestore, onDelete } = row();
    await userEvent.click(screen.getByRole("button", { name: "Restore Old street set" }));
    await userEvent.click(screen.getByRole("button", { name: "Delete Old street set for good" }));
    expect(onRestore).toHaveBeenCalledWith(trashed());
    expect(onDelete).toHaveBeenCalledWith(trashed());
  });

  it("does not send a restore twice while one is running", async () => {
    const { onRestore } = row({}, true);
    const restore = screen.getByRole("button", { name: "Restore Old street set" });
    expect(restore).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(restore);
    expect(onRestore).not.toHaveBeenCalled();
  });
});
