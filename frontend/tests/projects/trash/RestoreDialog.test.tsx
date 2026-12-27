import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { RestoreDialog, suggestionOf } from "../../../src/projects/trash/RestoreDialog";
import { installFakeApi, requests } from "../../helpers/api";
import { renderInRouter } from "../../helpers/render";
import { apiError, envelope, project, trashed } from "../../helpers/projects";

/** Renders the dialog with the handlers as spies. */
function open(onRestored = vi.fn(), onClose = vi.fn()) {
  renderInRouter(<RestoreDialog project={trashed()} suggestion="Old street set (2)" onClose={onClose} onRestored={onRestored} />);
  return { onRestored, onClose };
}

describe("RestoreDialog", () => {
  it("restores under the suggestion when it is accepted as it is", async () => {
    installFakeApi(() => project());
    const { onRestored, onClose } = open();
    await userEvent.click(screen.getByRole("button", { name: "Restore with this name" }));
    await vi.waitFor(() => expect(onRestored).toHaveBeenCalledWith("Old street set (2)"));
    expect(onClose).toHaveBeenCalled();
    expect(requests[0]?.body).toEqual({ name: "Old street set (2)" });
  });

  it("takes the new suggestion when the chosen name is taken too", async () => {
    installFakeApi(() => envelope(409, "project_name_taken", { name: "Old street set (2)", suggestion: "Old street set (3)" }));
    open();
    await userEvent.click(screen.getByRole("button", { name: "Restore with this name" }));
    const field = screen.getByRole("textbox", { name: "Project name" });
    await vi.waitFor(() => expect(field).toHaveValue("Old street set (3)"));
    expect(within(screen.getByRole("dialog")).getByText(/Restore it as “Old street set \(3\)”/)).toBeInTheDocument();
  });

  it("refuses an empty name without calling the server", async () => {
    installFakeApi(() => project());
    open();
    await userEvent.clear(screen.getByRole("textbox", { name: "Project name" }));
    await userEvent.click(screen.getByRole("button", { name: "Restore with this name" }));
    expect(requests).toHaveLength(0);
    expect(await screen.findByRole("alert")).toBeInTheDocument();
  });

  it("shows another refusal under the field and keeps the name", async () => {
    installFakeApi(() => envelope(409, "project_purge_pending"));
    open();
    await userEvent.click(screen.getByRole("button", { name: "Restore with this name" }));
    expect(await screen.findByText("This project is being deleted for good, so it cannot be restored.")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Project name" })).toHaveValue("Old street set (2)");
  });

  it.each([
    [apiError(409, "project_name_taken", { suggestion: "A (2)" }), "A (2)"],
    [apiError(409, "project_name_taken", {}), null],
    [apiError(409, "other", { suggestion: "A" }), null],
    [new Error("x"), null],
  ])("reads the suggestion of %j", (error, expected) => {
    expect(suggestionOf(error)).toBe(expected);
  });
});
