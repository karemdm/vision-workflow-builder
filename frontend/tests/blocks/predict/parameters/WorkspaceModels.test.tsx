import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { WorkspaceModels } from "../../../../src/blocks/predict/parameters/WorkspaceModels";
import { requests } from "../../../helpers/api";
import { model } from "../../../helpers/inspector";
import { installParamsApi, type ParamsAnswers } from "../../../helpers/predictParams";
import { envelope } from "../../../helpers/projects";
import { renderWithProviders } from "../../../helpers/render";

/** Renders the panel of project "demo", which already uses model m1. */
function renderPanel(answers: ParamsAnswers = {}) {
  installParamsApi(answers);
  const onAdded = vi.fn();
  renderWithProviders(<WorkspaceModels projectId="demo" linked={new Set(["m1"])} onAdded={onAdded} />);
  return onAdded;
}

/** The model list requests sent so far. */
function listRequests() {
  return requests.filter((request) => request.url.pathname === "/api/v1/models");
}

describe("WorkspaceModels", () => {
  it("lists the workspace's models the project does not use, with a short hash for repeated names", async () => {
    renderPanel({
      workspace: [
        model({ id: "m1", name: "used" }),
        model({ id: "w1", name: "yolo", version: "aaaaaaaa1111" }),
        model({ id: "w2", name: "yolo", version: "bbbbbbbb2222", class_names: ["car"] }),
      ],
    });
    expect(await screen.findByText("yolo (sha aaaaaaa)")).toBeInTheDocument();
    expect(screen.getByText("yolo (sha bbbbbbb)")).toBeInTheDocument();
    expect(screen.getByText("1 class")).toBeInTheDocument();
    expect(screen.queryByText("used")).not.toBeInTheDocument();
  });

  it("searches the workspace's models by name on the server", async () => {
    renderPanel();
    expect(await screen.findByText("Every model of this workspace is already in this project.")).toBeInTheDocument();
    await userEvent.type(screen.getByRole("searchbox", { name: "Search models" }), "cars");
    expect(await screen.findByText("No model matches “cars”.")).toBeInTheDocument();
    await waitFor(() => expect(listRequests().at(-1)?.url.searchParams.get("q")).toBe("cars"));
  });

  it("links a model to the project and hands it over", async () => {
    const onAdded = renderPanel({ workspace: [model({ id: "w1", name: "yolo-cars" })] });
    await userEvent.click(await screen.findByRole("button", { name: "Add yolo-cars to this project" }));
    await waitFor(() => expect(onAdded).toHaveBeenCalledWith(expect.objectContaining({ id: "w1", name: "yolo-cars" })));
  });

  it("says why a link was refused", async () => {
    const onAdded = renderPanel({ workspace: [model({ id: "w1", name: "yolo-cars" })], link: () => envelope(409, "project_archived") });
    await userEvent.click(await screen.findByRole("button", { name: "Add yolo-cars to this project" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("archived");
    expect(onAdded).not.toHaveBeenCalled();
  });

  it("offers a retry when the workspace's models could not be loaded", async () => {
    renderPanel({ workspace: envelope(500, "internal_error") });
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load the models of this workspace.");
    const sent = listRequests().length;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(listRequests().length).toBeGreaterThan(sent));
  });
});
