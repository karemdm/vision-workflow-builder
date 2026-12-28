import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { useLocation } from "react-router";
import { TASK_CHOICES, useImportForm, useTaskChoices } from "../../../src/blocks/import_data/useImportForm";
import { requests } from "../../helpers/api";
import { task } from "../../helpers/data";
import { installImportApi } from "../../helpers/importBlock";
import { pipelineVersion } from "../../helpers/pipeline";
import { renderInRouter } from "../../helpers/render";

const KEY = "vwb.pipelineDraft.demo";

/** Drives the form hook of block import_1 over canvas v3 with buttons, and shows its state. */
function Probe() {
  const state = useImportForm("demo", pipelineVersion(3), "import_1");
  const { search } = useLocation();
  return (
    <>
      <p>{`step ${state.step} at ${search} · attempt ${state.attempt} · ${JSON.stringify(state.errors)}`}</p>
      <button onClick={() => state.change("name", "Site A")}>name</button>
      <button onClick={() => state.change("path", "")}>clear path</button>
      <button onClick={() => state.change("jobSize", "x")}>bad size</button>
      <button onClick={state.goNext}>next</button>
      <button onClick={() => state.checkAll()}>check</button>
    </>
  );
}

/** Shows the task choices of project demo. */
function Choices() {
  return <p>{useTaskChoices("demo").map((item) => item.name).join(", ")}</p>;
}

/** Renders the probe at a query string. */
function show(search = "") {
  installImportApi();
  return renderInRouter(<Probe />, { path: `/${search}` });
}

describe("useTaskChoices", () => {
  it("loads the newest tasks of the project", async () => {
    installImportApi({ tasks: [task(), task({ id: "t2", name: "Second" })] });
    renderInRouter(<Choices />);
    expect(await screen.findByText("Site photos, Second")).toBeInTheDocument();
    expect(requests[0]?.url.searchParams.get("limit")).toBe(String(TASK_CHOICES));
  });
});

describe("useImportForm", () => {
  it("reads the step from the URL, Source by default", () => {
    show("?step=settings");
    expect(screen.getByText(/^step settings/)).toBeInTheDocument();
  });

  it("writes a valid edit to the canvas draft, even without a folder, but not an invalid one", async () => {
    show();
    await userEvent.click(screen.getByRole("button", { name: "name" }));
    expect(localStorage.getItem(KEY)).toContain("Site A");
    await userEvent.click(screen.getByRole("button", { name: "clear path" }));
    expect(localStorage.getItem(KEY)).toContain('"source_path":null');
    await userEvent.click(screen.getByRole("button", { name: "bad size" }));
    expect(localStorage.getItem(KEY)).toContain('"source_path":null');
    expect(localStorage.getItem(KEY)).toContain('"job_size":50');
  });

  it("moves to the next step only when the fields of this one are valid", async () => {
    show();
    await userEvent.click(screen.getByRole("button", { name: "clear path" }));
    await userEvent.click(screen.getByRole("button", { name: "next" }));
    expect(screen.getByText(/attempt 1 · {"path":"required"}/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "bad size" }));
    expect(screen.getByText(/{"path":"required"}/)).toBeInTheDocument();
  });

  it("goes from Source to What to bring", async () => {
    show();
    await userEvent.click(screen.getByRole("button", { name: "next" }));
    await waitFor(() => expect(screen.getByText(/^step settings at \?step=settings · attempt 0 · {}/)).toBeInTheDocument());
  });

  it("checks every field, sending the form to the step of the first error", async () => {
    show("?step=check");
    await userEvent.click(screen.getByRole("button", { name: "bad size" }));
    await userEvent.click(screen.getByRole("button", { name: "check" }));
    await waitFor(() => expect(screen.getByText(/^step settings at \?step=settings · attempt 1 · {"jobSize":"integer"}/)).toBeInTheDocument());
  });
});
