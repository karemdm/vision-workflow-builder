import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { installFakeApi, requests, type FakeHandler } from "../../helpers/api";
import { renderPage } from "../../helpers/render";
import { envelope, is, project, projectPage, trashed, trashSummary } from "../../helpers/projects";

/** Answers the trash list and anything else with a project, or 204 for the deletes. */
function trashApi(items = [trashed(), trashed({ id: "p2", name: "Leaf pilot", bytes: 1717986918 })], other: FakeHandler = () => project()): FakeHandler {
  return (request) => {
    if (is(request, "GET", "/trash")) {
      return projectPage(items);
    }
    if (is(request, "GET", "/trash/summary")) {
      return trashSummary(items);
    }
    return other(request);
  };
}

/** The Restore, Delete for good and Empty buttons by their accessible name. */
const button = (name: string | RegExp) => screen.findByRole("button", { name });

beforeEach(() => window.localStorage.clear());

describe("TrashPage", () => {
  it("lists the trashed projects with their sizes and the total the trash holds", async () => {
    installFakeApi(trashApi());
    await renderPage("/settings/trash");
    const row = (await screen.findByText("Old street set")).closest("li") as HTMLElement;
    expect(within(row).getByText(/5\.1 GB/)).toBeInTheDocument();
    expect(await screen.findByText("2 projects · 6.7 GB")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Projects" })).toHaveAttribute("href", "/");
    expect(requests[0]?.url.searchParams.get("limit")).toBe("50");
  });

  it("says the trash is empty and offers no Empty button", async () => {
    installFakeApi(trashApi([]));
    await renderPage("/settings/trash");
    expect(await screen.findByText("The trash is empty.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Empty the trash" })).not.toBeInTheDocument();
  });

});

describe("TrashPage restore", () => {
  it("restores a project under its own name and says so", async () => {
    installFakeApi(trashApi());
    await renderPage("/settings/trash");
    await userEvent.click(await button("Restore Old street set"));
    expect(await screen.findByText("Project “Old street set” restored.")).toBeInTheDocument();
    expect(requests.find((request) => is(request, "POST", "/projects/p1/restore"))?.body).toBeUndefined();
  });

  it("offers the suggested name when the name is taken, lets the person edit it and restores under it", async () => {
    installFakeApi(
      trashApi(undefined, (request) =>
        request.body === undefined ? envelope(409, "project_name_taken", { name: "Old street set", suggestion: "Old street set (2)" }) : project(),
      ),
    );
    await renderPage("/settings/trash");
    await userEvent.click(await button("Restore Old street set"));
    const dialog = await screen.findByRole("dialog", { name: "Restore “Old street set” under another name?" });
    const field = within(dialog).getByRole("textbox", { name: "Project name" });
    expect(field).toHaveValue("Old street set (2)");
    await userEvent.clear(field);
    await userEvent.type(field, "Street set 2020");
    await userEvent.click(within(dialog).getByRole("button", { name: "Restore with this name" }));
    expect(await screen.findByText("Project “Street set 2020” restored.")).toBeInTheDocument();
    expect(requests.find((request) => request.body !== undefined)?.body).toEqual({ name: "Street set 2020" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("shows a refusal of Restore as a toast", async () => {
    installFakeApi(trashApi(undefined, () => envelope(409, "project_purge_pending")));
    await renderPage("/settings/trash");
    await userEvent.click(await button("Restore Old street set"));
    expect(await screen.findByText("This project is being deleted for good, so it cannot be restored.")).toBeInTheDocument();
  });

});

describe("TrashPage delete for good and empty", () => {
  it("asks before deleting for good, naming the size, and deletes", async () => {
    installFakeApi(trashApi(undefined, () => new Response(null, { status: 204 })));
    await renderPage("/settings/trash");
    await userEvent.click(await button("Delete Old street set for good"));
    const dialog = await screen.findByRole("dialog", { name: "Delete “Old street set” for good?" });
    expect(within(dialog).getByText(/freeing 5\.1 GB/)).toBeInTheDocument();
    expect(requests.some((request) => request.method === "DELETE")).toBe(false);
    await userEvent.click(within(dialog).getByRole("button", { name: "Delete for good" }));
    expect(await screen.findByText("Project “Old street set” deleted for good.")).toBeInTheDocument();
    expect(requests.find((request) => request.method === "DELETE")?.url.pathname).toBe("/api/v1/projects/p1");
  });

  it.each([
    ["activity_running", "An activity is running. Wait for it to finish to delete for good; you can restore now."],
    ["project_not_in_trash", "This project is not in the trash, so it cannot be deleted for good."],
  ])("keeps the dialog open with the reason when delete for good is refused with %s", async (code, message) => {
    installFakeApi(trashApi(undefined, () => envelope(409, code)));
    await renderPage("/settings/trash");
    await userEvent.click(await button("Delete Old street set for good"));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Delete for good" }));
    expect(await within(screen.getByRole("dialog")).findByText(message)).toBeInTheDocument();
  });

  it("confirms Empty the trash with the size that will be freed, then empties", async () => {
    installFakeApi(trashApi(undefined, () => new Response(null, { status: 204 })));
    await renderPage("/settings/trash");
    await userEvent.click(await button("Empty the trash"));
    const dialog = await screen.findByRole("dialog", { name: "Empty the trash?" });
    expect(await within(dialog).findByText("2 projects will be deleted for good, freeing 6.7 GB.")).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Empty the trash" }));
    expect(await screen.findByText("Trash emptied. 6.7 GB freed.")).toBeInTheDocument();
    expect(requests.some((request) => is(request, "POST", "/trash/empty"))).toBe(true);
  });

  it("shows the refusal of Empty while an activity runs", async () => {
    installFakeApi(trashApi(undefined, () => envelope(409, "activity_running")));
    await renderPage("/settings/trash");
    await userEvent.click(await button("Empty the trash"));
    const dialog = await screen.findByRole("dialog", { name: "Empty the trash?" });
    await userEvent.click(await within(dialog).findByRole("button", { name: "Empty the trash" }));
    expect(await within(dialog).findByText(/An activity is running/)).toBeInTheDocument();
  });

});

describe("TrashPage dialogs and errors", () => {
  it("leaves everything alone when a dialog is cancelled", async () => {
    installFakeApi(trashApi());
    await renderPage("/settings/trash");
    await userEvent.click(await button("Delete Old street set for good"));
    await userEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(requests.some((request) => request.method !== "GET")).toBe(false);
  });

  it("shows a load error with a retry", async () => {
    installFakeApi(() => envelope(400, "bad_request"));
    await renderPage("/settings/trash");
    expect(await screen.findByRole("button", { name: "Try again" })).toBeInTheDocument();
  });
});
