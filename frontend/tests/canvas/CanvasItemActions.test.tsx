import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { useEffect, type ReactNode } from "react";
import { CanvasItemActions, NO_ITEM_OPTIONS, connectTarget, type CanvasItemOptions } from "../../src/canvas/CanvasItemActions";
import { useCanvasEditor, type CanvasEditing } from "../../src/canvas/useCanvasEditor";
import { requests } from "../helpers/api";
import { envelope } from "../helpers/data";
import { renderInRouter } from "../helpers/render";
import { IMPORT_PREDICT, PIPELINE_BLOCKS, installPipelineApi, type PipelineAnswers } from "../helpers/pipeline";

/** The editor the harness last rendered. */
let editor: CanvasEditing | undefined;

/**
 * Keeps the editor the harness rendered, for the checks.
 * @param editing - The editor.
 */
function keep(editing: CanvasEditing): void {
  editor = editing;
}

/** The actions of one block over a canvas editor of the Import → Predict canvas. */
function Harness({ nodeId, options, onOpen, readOnly }: { nodeId: string; options: CanvasItemOptions; onOpen?: (id: string) => void; readOnly: boolean }): ReactNode {
  const editing = useCanvasEditor({ opened: IMPORT_PREDICT, catalogue: PIPELINE_BLOCKS, readOnly });
  useEffect(() => keep(editing));
  return editing.graph.nodes.has(nodeId) ? <CanvasItemActions projectId="demo" editing={editing} nodeId={nodeId} options={options} onOpen={onOpen} /> : null;
}

/** Renders one block's actions over the fake pipeline API. */
function renderActions(nodeId: string, options: Partial<CanvasItemOptions> = {}, onOpen?: (id: string) => void, readOnly = false, answers: PipelineAnswers = {}) {
  installPipelineApi(answers);
  renderInRouter(<Harness nodeId={nodeId} options={{ ...NO_ITEM_OPTIONS, ...options }} onOpen={onOpen} readOnly={readOnly} />);
}

/** The group of a block's action buttons. */
const group = (block: string): HTMLElement => screen.getByRole("group", { name: `Actions for ${block}` });

describe("connectTarget", () => {
  it("opens the connect list from the first input, else the first output, and from nothing for an unknown block", () => {
    renderActions("predict_1");
    const editing = editor as CanvasEditing;
    expect(connectTarget(editing, "predict_1")).toEqual({ endpoint: { node: "predict_1", port: "items" }, side: "input" });
    expect(connectTarget(editing, "import_1")).toEqual({ endpoint: { node: "import_1", port: "items" }, side: "output" });
    expect(connectTarget(editing, "missing")).toBeUndefined();
  });
});

describe("CanvasItemActions in the list view", () => {
  it("offers every canvas action on a running block and runs each one", async () => {
    const run = vi.fn();
    const onConnect = vi.fn();
    const onShow = vi.fn();
    const onOpen = vi.fn();
    const onParameters = vi.fn();
    renderActions("predict_1", { run, onConnect, onShow, onParameters, panel: true }, onOpen);
    const actions = group("Predict");
    await waitFor(() => expect(within(actions).getByRole("button", { name: "Stop block…" })).toBeInTheDocument());
    expect(within(actions).getAllByRole("button").map((button) => button.textContent)).toEqual(["Open", "Parameters", "Run block", "Run from here", "Stop block…", "Last run", "Connect…", "Show on canvas", "Remove"]);
    for (const name of ["Open", "Parameters", "Run block", "Run from here", "Last run", "Connect…", "Show on canvas"]) {
      await userEvent.click(within(actions).getByRole("button", { name }));
    }
    expect(onOpen).toHaveBeenCalledWith("predict_1");
    expect(onParameters).toHaveBeenCalledWith("predict_1");
    expect(run.mock.calls).toEqual([[{ scope: "block", blockId: "predict_1" }], [{ scope: "from", blockId: "predict_1" }]]);
    expect([...(editor?.selection.nodes ?? [])]).toEqual(["predict_1"]);
    expect(onConnect).toHaveBeenCalledWith({ endpoint: { node: "predict_1", port: "items" }, side: "input" });
    expect(onShow).toHaveBeenCalledWith("predict_1");
  });

  it("removes the block with Remove, as one step that can be undone", async () => {
    renderActions("predict_1");
    await userEvent.click(within(group("Predict")).getByRole("button", { name: "Remove" }));
    expect(editor?.document.nodes.map((node) => node.id)).toEqual(["import_1"]);
    expect(editor?.undoAction?.kind).toBe("remove");
  });

  it("stops only the running block's run after asking, saying what is kept", async () => {
    renderActions("predict_1");
    await userEvent.click(await within(group("Predict")).findByRole("button", { name: "Stop block…" }));
    const dialog = await screen.findByRole("dialog", { name: "Stop Predict?" });
    expect(dialog).toHaveTextContent("Other blocks keep their outputs.Blocks after it in this run will not start.");
    expect(within(dialog).getByRole("button", { name: "Keep running" })).toHaveFocus();
    await userEvent.click(within(dialog).getByRole("button", { name: "Stop block" }));
    expect(await screen.findByText("Stopping the block. Other blocks keep their outputs.")).toBeInTheDocument();
    expect(requests.filter((request) => request.method === "POST").map((request) => request.url.pathname)).toEqual(["/api/v1/projects/demo/block-runs/br_2/cancel"]);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("says in the Stop dialog why a block run could not be stopped", async () => {
    renderActions("predict_1", {}, undefined, false, { stop: () => envelope(409, "block_run_finished") });
    await userEvent.click(await within(group("Predict")).findByRole("button", { name: "Stop block…" }));
    const dialog = await screen.findByRole("dialog", { name: "Stop Predict?" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Stop block" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("This block run has already ended, so there is nothing to stop.");
  });

  it("shows Last run in a sheet without a side panel, and offers no edit, run or Stop on a read-only idle block", async () => {
    renderActions("import_1", {}, undefined, true);
    const actions = group("Import");
    expect(within(actions).getAllByRole("button").map((button) => button.textContent)).toEqual(["Last run"]);
    await userEvent.click(within(actions).getByRole("button", { name: "Last run" }));
    expect(await screen.findByRole("dialog", { name: "Last run" })).toHaveTextContent("Import");
  });
});

describe("CanvasItemActions on a phone", () => {
  it("shows Open beside a ⋯ menu with Run block, Run from here, Stop block… and Last run", async () => {
    const run = vi.fn();
    const onOpen = vi.fn();
    renderActions("predict_1", { run, phone: true }, onOpen, true);
    await userEvent.click(screen.getByRole("button", { name: "Open Predict" }));
    expect(onOpen).toHaveBeenCalledWith("predict_1");
    await userEvent.click(screen.getByRole("button", { name: "Actions for Predict" }));
    await waitFor(() => expect(within(screen.getByRole("menu")).getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Run block", "Run from here", "Stop block…", "Last run"]));
    await userEvent.click(screen.getByRole("menuitem", { name: "Run block" }));
    expect(run).toHaveBeenCalledWith({ scope: "block", blockId: "predict_1" });
  });

  it("shows Last run from the ⋯ menu on the whole screen and gives the focus back to ⋯ on Back", async () => {
    renderActions("predict_1", { phone: true }, undefined, true);
    const more = screen.getByRole("button", { name: "Actions for Predict" });
    await userEvent.click(more);
    await userEvent.click(await screen.findByRole("menuitem", { name: "Last run" }));
    const dialog = await screen.findByRole("dialog", { name: "Last run" });
    expect(dialog).toHaveClass("dialog--fullscreen");
    await userEvent.click(within(dialog).getByRole("button", { name: "Back to the blocks" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(more).toHaveFocus();
  });
});
