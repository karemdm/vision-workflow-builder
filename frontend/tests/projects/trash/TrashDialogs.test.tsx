import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DeleteForGoodDialog, EmptyTrashDialog } from "../../../src/projects/trash/TrashDialogs";
import { installFakeApi, requests } from "../../helpers/api";
import { renderInRouter } from "../../helpers/render";
import { envelope, is, trashed, trashSummary } from "../../helpers/projects";

describe("DeleteForGoodDialog", () => {
  it("reports the deleted project and closes", async () => {
    installFakeApi(() => new Response(null, { status: 204 }));
    const handlers = { onClose: vi.fn(), onDeleted: vi.fn() };
    renderInRouter(<DeleteForGoodDialog project={trashed()} {...handlers} />);
    expect(screen.getByText("This cannot be undone. It is refused while any activity runs.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Delete for good" }));
    await waitFor(() => expect(handlers.onDeleted).toHaveBeenCalledWith(trashed()));
    expect(handlers.onClose).toHaveBeenCalled();
  });
});

describe("EmptyTrashDialog", () => {
  it("keeps the button disabled until the size is known, then reports the freed bytes", async () => {
    installFakeApi((request) => (is(request, "GET", "/trash/summary") ? trashSummary([trashed({ bytes: 1024 })]) : new Response(null, { status: 204 })));
    const handlers = { onClose: vi.fn(), onEmptied: vi.fn() };
    renderInRouter(<EmptyTrashDialog {...handlers} />);
    expect(screen.getByRole("button", { name: "Empty the trash" })).toBeDisabled();
    await screen.findByText("1 project will be deleted for good, freeing 1 kB.");
    await userEvent.click(screen.getByRole("button", { name: "Empty the trash" }));
    await waitFor(() => expect(handlers.onEmptied).toHaveBeenCalledWith(1024));
    expect(handlers.onClose).toHaveBeenCalled();
  });

  it("shows why the size could not be read and tries again", async () => {
    installFakeApi(() => envelope(400, "bad_request"));
    renderInRouter(<EmptyTrashDialog onClose={vi.fn()} onEmptied={vi.fn()} />);
    await userEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await waitFor(() => expect(requests.length).toBeGreaterThan(1));
  });
});
