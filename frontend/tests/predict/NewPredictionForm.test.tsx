import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { NewPredictionForm } from "../../src/predict/NewPredictionForm";
import { SCOPE_STORAGE_PREFIX } from "../../src/predict/predictForm";
import { installFakeApi, requests } from "../helpers/api";
import { envelope, paged, task } from "../helpers/data";
import { installPredictApi, type PredictServer } from "../helpers/predict";
import { renderInRouter } from "../helpers/render";

const PATH = "/p/demo/deploy/predict";

/** Renders the form over a fake server and returns it. */
async function renderForm(overrides: Partial<PredictServer> = {}) {
  installPredictApi(overrides);
  const result = renderInRouter(<NewPredictionForm projectId="demo" />, { path: PATH });
  const form = await screen.findByRole("region", { name: "New prediction" });
  return { ...result, form };
}

/** The Predict button. */
function predictButton(): HTMLElement {
  return screen.getByRole("button", { name: "Predict" });
}

describe("NewPredictionForm", () => {
  it("preselects the latest version, names its blocks in run order and starts a run on the chosen task", async () => {
    const user = userEvent.setup();
    const { form, router } = await renderForm();
    const workflow = await within(form).findByRole("combobox", { name: "Workflow" });
    expect(workflow).toHaveDisplayValue("Version 3 (latest) · saved Dec 24");
    expect(await within(form).findByRole("list", { name: "Blocks of this version in run order" })).toHaveTextContent("InputKeep bestOutput");
    expect(within(form).getByRole("link", { name: /Open in editor/ })).toHaveAttribute("href", "/p/demo/workflow?v=3");
    expect(predictButton()).toBeDisabled();
    expect(within(form).getByText("Choose a task or a job to run on.")).toBeInTheDocument();
    await user.selectOptions(within(form).getByRole("combobox", { name: "Task" }), "Site photos (120 images)");
    expect(within(form).getByText(/^120 images · CPU queue · results are kept/)).toBeInTheDocument();
    await user.click(predictButton());
    await waitFor(() => expect(router.state.location.pathname).toBe("/p/demo/deploy/predict/runs/r9"));
    expect(requests.find((request) => request.method === "POST")?.body).toEqual({ scope: { kind: "task", task_id: "t1" }, version_number: 3 });
    expect(await screen.findByText("Prediction queued: 120 images.")).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem(`${SCOPE_STORAGE_PREFIX}demo`) ?? "{}")).toEqual({ kind: "task", taskId: "t1", jobId: "" });
  });

  it("runs on one job of a task, named from 1 with its size", async () => {
    const user = userEvent.setup();
    const { form } = await renderForm();
    await user.click(await within(form).findByRole("radio", { name: "A job" }));
    const jobSelect = within(form).getByRole("combobox", { name: "Job" });
    expect(jobSelect).toBeDisabled();
    await user.selectOptions(within(form).getByRole("combobox", { name: "Task" }), "t1");
    await user.selectOptions(jobSelect, await within(form).findByRole("option", { name: "Job 2 (50 items)" }));
    await user.click(predictButton());
    await waitFor(() => expect(requests.some((request) => request.method === "POST")).toBe(true));
    expect(requests.find((request) => request.method === "POST")?.body).toMatchObject({ scope: { kind: "job", job_id: "j1" } });
  });

  it("offers an older version and refuses one without an Output block, with a link to the editor", async () => {
    const user = userEvent.setup();
    const { form } = await renderForm();
    await user.selectOptions(await within(form).findByRole("combobox", { name: "Workflow" }), "2");
    const reason = await within(form).findByText(/This version has no Output block/);
    expect(within(reason.parentElement as HTMLElement).getByRole("link", { name: "Open in editor" })).toHaveAttribute("href", "/p/demo/workflow?v=2");
    expect(predictButton()).toHaveAccessibleDescription(/no Output block/);
  });
});

describe("NewPredictionForm disabled reasons and errors", () => {
  it.each([
    ["no saved version", { versions: [] }, "Save a workflow version first.", "/p/demo/workflow"],
    ["no data", { tasks: [] }, "Import images or videos first.", "/p/demo/data/import"],
  ])("disables Predict when there is %s and links to the fix", async (_name, overrides, message, href) => {
    const { form } = await renderForm(overrides);
    const reason = await within(form).findByText(message);
    expect(within(reason.parentElement as HTMLElement).getByRole("link")).toHaveAttribute("href", href);
    expect(predictButton()).toBeDisabled();
  });

  it("disables Predict in an archived project", async () => {
    const { form } = await renderForm({ archived: true });
    expect(await within(form).findByText("This project is archived, so no prediction can start.")).toBeInTheDocument();
    expect(predictButton()).toBeDisabled();
  });

  it("keeps the form when the server refuses and says why, with a link to Models", async () => {
    const user = userEvent.setup();
    const { form, router } = await renderForm({ start: envelope(404, "model_not_found") });
    await user.selectOptions(await within(form).findByRole("combobox", { name: "Task" }), "t1");
    await user.click(predictButton());
    const alert = await within(form).findByRole("alert");
    expect(alert).toHaveTextContent("A model of this workflow is no longer in Models.");
    expect(within(alert).getByRole("link", { name: "Open Models" })).toHaveAttribute("href", "/p/demo/models");
    expect(router.state.location.pathname).toBe(PATH);
    await user.selectOptions(within(form).getByRole("combobox", { name: "Task" }), "");
    expect(within(form).queryByRole("alert")).not.toBeInTheDocument();
  });

  it("loads more tasks on demand and keeps Items I chose for a later step", async () => {
    const user = userEvent.setup();
    const server = await renderForm({ tasksNext: "c2" });
    expect(await within(server.form).findByRole("radio", { name: "Items I chose" })).toBeDisabled();
    await user.click(await within(server.form).findByRole("button", { name: "Load more tasks" }));
    await waitFor(() => expect(requests.some((request) => request.url.searchParams.get("cursor") === "c2")).toBe(true));
    expect(within(server.form).queryByRole("button", { name: "Load more tasks" })).not.toBeInTheDocument();
  });

  it("says when the tasks or versions cannot be loaded and tries again", async () => {
    const user = userEvent.setup();
    let fail = true;
    installFakeApi((request) => (request.url.pathname.endsWith("/tasks") && fail ? envelope(400, "bad_request") : paged([task()])));
    renderInRouter(<NewPredictionForm projectId="demo" />, { path: PATH });
    const message = await screen.findByText("Could not load the tasks or the workflow versions.");
    fail = false;
    await user.click(within(message.parentElement as HTMLElement).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByText("Could not load the tasks or the workflow versions.")).not.toBeInTheDocument());
  });
});
