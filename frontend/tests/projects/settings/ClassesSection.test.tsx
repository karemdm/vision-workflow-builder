import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ClassesSection } from "../../../src/projects/settings/ClassesSection";
import { installFakeApi, requests, type FakeRequest } from "../../helpers/api";
import { renderWithProviders } from "../../helpers/render";
import { envelope, projectClass } from "../../helpers/projects";

const CLASSES = [
  projectClass({ id: "a", name: "car", color: "#111111" }),
  projectClass({ id: "b", name: "bus", position: 1, color: "#222222" }),
  projectClass({ id: "z", name: "old", archived: true }),
];

/** Serves the classes and echoes a save. */
function serve(onPut: (request: FakeRequest) => unknown = () => []): void {
  installFakeApi((request) => (request.method === "PUT" ? onPut(request) : CLASSES));
}

/** The class lists the PUT requests sent. */
function saved(): unknown[] {
  return requests.filter((request) => request.method === "PUT").map((request) => (request.body as { classes: unknown }).classes);
}

describe("ClassesSection", () => {
  it("lists the active classes, then the archived ones", async () => {
    serve();
    renderWithProviders(<ClassesSection projectId="p1" />);
    expect(await screen.findByLabelText("Name of class 2")).toHaveValue("bus");
    expect(screen.getByText("old")).toBeInTheDocument();
  });

  it("reorders, and Undo saves the list as it was", async () => {
    serve();
    renderWithProviders(<ClassesSection projectId="p1" />);
    await userEvent.click(await screen.findByRole("button", { name: "Move car down" }));
    await waitFor(() => expect(saved()).toHaveLength(1));
    expect((saved()[0] as { id: string }[]).map((spec) => spec.id)).toEqual(["b", "a"]);
    await userEvent.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() => expect(saved()).toHaveLength(2));
    expect((saved()[1] as { id: string }[]).map((spec) => spec.id)).toEqual(["a", "b"]);
  });

  it("archives by leaving the class out of the list", async () => {
    serve();
    renderWithProviders(<ClassesSection projectId="p1" />);
    await userEvent.click(await screen.findByRole("button", { name: "Archive bus" }));
    await waitFor(() => expect(saved()).toEqual([[{ id: "a", name: "car", color: "#111111" }]]));
    expect(await screen.findByText("bus archived.")).toBeInTheDocument();
  });

  it("renames, adds with a default colour and restores", async () => {
    serve();
    renderWithProviders(<ClassesSection projectId="p1" />);
    const name = await screen.findByLabelText("Name of class 1");
    await userEvent.type(name, "go{Enter}");
    await userEvent.type(screen.getByLabelText("Name of the new class"), "van{Enter}");
    await userEvent.click(screen.getByRole("button", { name: "Restore" }));
    await waitFor(() => expect(saved()).toHaveLength(3));
    expect(saved()[0]).toMatchObject([{ id: "a", name: "cargo" }, { id: "b" }]);
    expect(saved()[1]).toMatchObject([{ id: "a" }, { id: "b" }, { name: "van", color: expect.stringMatching(/^#[0-9a-f]{6}$/) as string }]);
    expect(saved()[2]).toMatchObject([{ id: "a" }, { id: "b" }, { id: "z", name: "old" }]);
  });

  it("shows a repeated name as a class problem", async () => {
    serve(() => envelope(409, "class_name_taken", { name: "bus" }));
    renderWithProviders(<ClassesSection projectId="p1" />);
    await userEvent.type(await screen.findByLabelText("Name of class 1"), "{Backspace}{Backspace}{Backspace}bus{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent("bus");
  });

  it("says so when there are no classes, and when loading fails", async () => {
    installFakeApi(() => []);
    const { unmount } = renderWithProviders(<ClassesSection projectId="p1" />);
    expect(await screen.findByText("This project has no classes yet.")).toBeInTheDocument();
    unmount();
    installFakeApi(() => envelope(404, "project_not_found"));
    renderWithProviders(<ClassesSection projectId="p1" />);
    expect(await screen.findByRole("alert")).toBeInTheDocument();
  });
});
