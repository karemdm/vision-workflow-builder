import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ImportModelForm } from "../../../src/projects/settings/ImportModelForm";
import { installFakeApi, requests } from "../../helpers/api";
import { renderWithProviders } from "../../helpers/render";
import { envelope } from "../../helpers/projects";
import { projectModel } from "../../helpers/settings";

describe("ImportModelForm", () => {
  it("imports the file for the project, then clears the form", async () => {
    installFakeApi(() => projectModel({ name: "Detector" }));
    renderWithProviders(<ImportModelForm projectId="p1" />);
    const button = screen.getByRole("button", { name: "Import a model" });
    expect(button).toBeDisabled();
    await userEvent.type(screen.getByLabelText(/Path of the/), "C:\\m.onnx");
    await userEvent.click(button);
    expect(await screen.findByText("Detector imported and linked.")).toBeInTheDocument();
    expect(requests[0]?.url.search).toBe("?project_id=p1");
    await waitFor(() => expect(screen.getByLabelText(/Path of the/)).toHaveValue(""));
  });

  it("shows why the import failed", async () => {
    installFakeApi(() => envelope(409, "project_archived"));
    renderWithProviders(<ImportModelForm projectId="p1" />);
    await userEvent.type(screen.getByLabelText(/Path of the/), "C:\\m.onnx{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent("archived");
  });
});
