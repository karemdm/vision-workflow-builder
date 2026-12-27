import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ModelsSection } from "../../../src/projects/settings/ModelsSection";
import { installFakeApi, requests, type FakeHandler } from "../../helpers/api";
import { renderWithProviders } from "../../helpers/render";
import { envelope } from "../../helpers/projects";
import { projectModel } from "../../helpers/settings";

/** Serves the models and answers the removal with the handler. */
function serve(remove: FakeHandler = () => new Response(null, { status: 204 })): void {
  installFakeApi((request) => (request.method === "GET" ? [projectModel(), projectModel({ id: "m2", name: "Segmenter", task: "other" })] : remove(request)));
}

describe("ModelsSection", () => {
  it("lists name, task, format and size of each linked model", async () => {
    serve();
    renderWithProviders(<ModelsSection projectId="p1" />);
    const row = (await screen.findByText("Detector")).closest("tr");
    expect(within(row as HTMLElement).getByText("Detection")).toBeInTheDocument();
    expect(within(row as HTMLElement).getByText(/^2\s?kB$/i)).toBeInTheDocument();
    expect(screen.getByText("other")).toBeInTheDocument();
  });

  it("removes a model from the project, and Undo links it again", async () => {
    serve();
    renderWithProviders(<ModelsSection projectId="p1" />);
    await userEvent.click(await screen.findByRole("button", { name: "Remove Detector from the project" }));
    expect(await screen.findByText("Detector removed from the project.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(requests.some((request) => request.method === "PUT" && request.url.pathname.endsWith("/models/m1"))).toBe(true));
    expect(requests.find((request) => request.method === "DELETE")?.url.pathname).toBe("/api/v1/projects/p1/models/m1");
  });

  it("names the blocks that still use the model when the removal is refused", async () => {
    serve(() => envelope(409, "model_in_use", { blocks: [{ block_id: "predict-1", kind: "predict" }] }));
    renderWithProviders(<ModelsSection projectId="p1" />);
    await userEvent.click(await screen.findByRole("button", { name: "Remove Detector from the project" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Used by predict-1. Change the model there first.");
  });

  it("says so when no model is linked, and when loading fails", async () => {
    installFakeApi(() => []);
    const { unmount } = renderWithProviders(<ModelsSection projectId="p1" />);
    expect(await screen.findByText("No model is linked to this project yet.")).toBeInTheDocument();
    unmount();
    installFakeApi(() => envelope(404, "project_not_found"));
    renderWithProviders(<ModelsSection projectId="p1" />);
    expect(await screen.findByRole("alert")).toBeInTheDocument();
  });
});
