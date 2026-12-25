import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { WORKFLOW_ROUTES } from "../../src/workflow/workflowRoutes";
import { renderPage } from "../helpers/render";
import { installWorkflowApi } from "../helpers/workflow";

describe("workflow routes", () => {
  it("serves the editor at /p/:pid/workflow in English and Portuguese", async () => {
    expect(WORKFLOW_ROUTES.map((route) => route.path)).toEqual(["workflow"]);
    installWorkflowApi();
    const english = await renderPage("/p/demo/workflow");
    expect(await screen.findByText("This project has no workflow yet. Creating its first version in the editor is not available yet.")).toBeInTheDocument();
    english.unmount();
    await renderPage("/p/demo/workflow", { language: "pt" });
    expect(screen.getByRole("heading", { level: 1, name: "Workflow" })).toBeInTheDocument();
  });
});
