import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ProjectDialogs } from "../../src/projects/ProjectDialogs";
import { installFakeApi, requests } from "../helpers/api";
import { renderWithProviders } from "../helpers/render";
import { envelope, is, project } from "../helpers/projects";

/** Renders one dialog state. */
function open(kind: "rename" | "archive" | "unarchive", onClose = vi.fn()) {
  renderWithProviders(<ProjectDialogs state={{ kind, project: project() }} onClose={onClose} />);
  return onClose;
}

describe("ProjectDialogs", () => {
  it("renders nothing without a state", () => {
    renderWithProviders(<ProjectDialogs state={null} onClose={vi.fn()} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("renames with the new name and closes", async () => {
    installFakeApi(() => project({ name: "Dock" }));
    const onClose = open("rename");
    const input = screen.getByLabelText("Project name");
    expect(input).toHaveValue("Street cameras");
    await userEvent.clear(input);
    await userEvent.type(input, "  Dock {Enter}");
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(requests.find((request) => is(request, "PATCH", "/projects/p1"))?.body).toEqual({ name: "Dock" });
    expect(screen.getByText("Renamed to Dock.")).toBeInTheDocument();
  });

});

describe("ProjectDialogs while working", () => {
  it("focuses the name field when the rename dialog opens", () => {
    installFakeApi();
    open("rename");
    expect(screen.getByLabelText("Project name")).toHaveFocus();
  });

  it.each([
    ["rename", "Rename"],
    ["archive", "Archive"],
  ] as const)("%s sends one request however often it is submitted while pending", async (kind, button) => {
    let release: (value: unknown) => void = () => undefined;
    installFakeApi(() => new Promise((resolve) => (release = resolve)));
    open(kind);
    const primary = screen.getByRole("button", { name: button });
    await userEvent.click(primary);
    await waitFor(() => expect(primary).toBeDisabled());
    await userEvent.click(primary);
    if (kind === "rename") {
      await userEvent.type(screen.getByLabelText("Project name"), "{Enter}");
    }
    expect(requests).toHaveLength(1);
    release(project());
  });

  it("refuses an empty name without calling the server", async () => {
    installFakeApi();
    open("rename");
    await userEvent.clear(screen.getByLabelText("Project name"));
    await userEvent.click(screen.getByRole("button", { name: "Rename" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Type a name for the project.");
    expect(requests).toHaveLength(0);
  });

  it("shows the server's name error next to the field", async () => {
    installFakeApi(() => envelope(409, "project_name_taken", { name: "Dock" }));
    const onClose = open("rename");
    await userEvent.click(screen.getByRole("button", { name: "Rename" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Another active project is already named “Dock”");
    expect(screen.getByLabelText("Project name")).toBeInvalid();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("shows an error that has no field below the form", async () => {
    installFakeApi(() => envelope(409, "project_archived"));
    open("rename");
    await userEvent.click(screen.getByRole("button", { name: "Rename" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("This project is archived");
    expect(screen.getByLabelText("Project name")).toBeValid();
  });

  it.each([
    ["archive", "Archive Street cameras?", "archive", "Street cameras archived."],
    ["unarchive", "Unarchive Street cameras?", "unarchive", "Street cameras is back in the list."],
  ] as const)("%s asks first and then calls the server", async (kind, title, path, toast) => {
    installFakeApi(() => project());
    const onClose = open(kind);
    expect(screen.getByRole("dialog", { name: title })).toBeInTheDocument();
    expect(requests).toHaveLength(0);
    await userEvent.click(screen.getByRole("button", { name: kind === "archive" ? "Archive" : "Unarchive" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(requests.some((request) => is(request, "POST", `/projects/p1/${path}`))).toBe(true);
    expect(screen.getByText(new RegExp(toast))).toBeInTheDocument();
  });

  it("shows why archiving failed and stays open", async () => {
    installFakeApi(() => envelope(404, "project_not_found"));
    const onClose = open("archive");
    await userEvent.click(screen.getByRole("button", { name: "Archive" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("no longer exists");
    expect(onClose).not.toHaveBeenCalled();
  });
});
