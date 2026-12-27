import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { GeneralSection } from "../../../src/projects/settings/GeneralSection";
import { installFakeApi, requests } from "../../helpers/api";
import { renderWithProviders } from "../../helpers/render";
import { envelope, project } from "../../helpers/projects";

/** The bodies of the PATCH requests so far. */
function patches(): unknown[] {
  return requests.filter((request) => request.method === "PATCH").map((request) => request.body);
}

describe("GeneralSection", () => {
  it("saves a changed name when the field loses focus, and Undo puts the old name back", async () => {
    installFakeApi(() => project({ name: "Dock" }));
    renderWithProviders(<GeneralSection project={project()} />);
    const name = screen.getByLabelText("Project name");
    await userEvent.clear(name);
    await userEvent.type(name, "  Dock ");
    await userEvent.tab();
    await waitFor(() => expect(patches()).toEqual([{ name: "Dock" }]));
    await userEvent.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() => expect(patches()).toEqual([{ name: "Dock" }, { name: "Street cameras" }]));
    expect(name).toHaveValue("Street cameras");
  });

  it("saves the description, and a blank one clears it", async () => {
    installFakeApi(() => project());
    renderWithProviders(<GeneralSection project={project({ description: "Old" })} />);
    const description = screen.getByLabelText("Description");
    expect(description).toHaveValue("Old");
    await userEvent.clear(description);
    await userEvent.tab();
    await waitFor(() => expect(patches()).toEqual([{ description: "" }]));
  });

  it("sends nothing when the value did not change, and refuses an empty name", async () => {
    renderWithProviders(<GeneralSection project={project()} />);
    const name = screen.getByLabelText("Project name");
    await userEvent.click(name);
    await userEvent.tab();
    expect(requests).toHaveLength(0);
    await userEvent.clear(name);
    await userEvent.tab();
    expect(await screen.findByRole("alert")).toHaveTextContent("Type a name for the project.");
    expect(requests).toHaveLength(0);
  });

  it("shows the server's refusal next to the name", async () => {
    installFakeApi(() => envelope(409, "project_name_taken", { name: "Dock" }));
    renderWithProviders(<GeneralSection project={project()} />);
    await userEvent.type(screen.getByLabelText("Project name"), "x");
    await userEvent.tab();
    expect(await screen.findByRole("alert")).toHaveTextContent("Dock");
  });
});
