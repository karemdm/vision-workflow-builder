import { fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ReactFlowProvider } from "@xyflow/react";
import { describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { CanvasView } from "../../src/canvas/CanvasView";
import { useCanvasEditor } from "../../src/canvas/useCanvasEditor";
import { renderInRouter } from "../helpers/render";
import { IMPORT_PREDICT, PIPELINE_BLOCKS, installPipelineApi, present } from "../helpers/pipeline";
import { stubFlowDom } from "../helpers/workflow";

/** The view over a canvas editor of the Import → Predict canvas. */
function Harness({ listView, onOpen }: { listView: boolean; onOpen?: (id: string) => void }): ReactNode {
  const editing = useCanvasEditor({ opened: IMPORT_PREDICT, catalogue: PIPELINE_BLOCKS, readOnly: false });
  return <CanvasView projectId="demo" editing={editing} listView={listView} issues={new Map([["predict_1", 2]])} onQuickAdd={() => undefined} onDropBlock={() => undefined} onOpen={onOpen} />;
}

/** Renders the canvas or its list over the fake pipeline API. */
function renderView(listView: boolean, onOpen?: (id: string) => void) {
  stubFlowDom();
  installPipelineApi();
  return renderInRouter(
    <ReactFlowProvider>
      <Harness listView={listView} onOpen={onOpen} />
    </ReactFlowProvider>,
  );
}

describe("CanvasView", () => {
  it("draws every block with its type line, state, key line and issue badge", async () => {
    renderView(false);
    expect(await screen.findByRole("application", { name: "Project canvas" })).toHaveAttribute("aria-roledescription", "pipeline canvas");
    const importNode = (await screen.findByText("Import", { selector: ".wf-node__title" })).closest(".wf-node") as HTMLElement;
    expect(within(importNode).getByText("Import · D:/clips")).toBeInTheDocument();
    expect(await within(importNode).findByText("Up to date")).toBeInTheDocument();
    expect(within(importNode).getByText("240 items")).toBeInTheDocument();
    const predictNode = screen.getByText("Predict", { selector: ".wf-node__title" }).closest(".wf-node") as HTMLElement;
    expect(await within(predictNode).findByText("Running 42%")).toBeInTheDocument();
    expect(within(predictNode).getByText("2 issues")).toBeInTheDocument();
  });

  it("lists the same blocks in the list view, with the same state words", async () => {
    renderView(true);
    const items = await screen.findAllByRole("listitem");
    expect(items.map((item) => within(item).getByRole("heading", { level: 3 }).textContent)).toEqual(["1. Import", "2. Predict"]);
    expect(await within(present(items[0])).findByText("Up to date")).toBeInTheDocument();
    expect(within(present(items[0])).getByText("Outputs: items to Predict › items.")).toBeInTheDocument();
    expect(await within(present(items[1])).findByText("Running 42%")).toBeInTheDocument();
  });

  it("opens a block by double-click or O on the canvas, and with Open in the list", async () => {
    const onOpen = vi.fn();
    const view = renderView(false, onOpen);
    const node = (await screen.findByText("Predict", { selector: ".wf-node__title" })).closest(".react-flow__node") as HTMLElement;
    fireEvent.doubleClick(node);
    fireEvent.keyDown(node, { key: "o", code: "KeyO" });
    expect(onOpen.mock.calls).toEqual([["predict_1"], ["predict_1"]]);
    view.unmount();
    renderView(true, onOpen);
    await userEvent.click(within(await screen.findByRole("group", { name: "Actions for Import" })).getByRole("button", { name: "Open" }));
    expect(onOpen).toHaveBeenLastCalledWith("import_1");
  });
});
