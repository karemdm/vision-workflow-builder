import { screen, within } from "@testing-library/react";
import { ReactFlowProvider } from "@xyflow/react";
import { describe, expect, it } from "vitest";
import type { ReactNode } from "react";
import { CanvasView } from "../../src/canvas/CanvasView";
import { useCanvasEditor } from "../../src/canvas/useCanvasEditor";
import { renderInRouter } from "../helpers/render";
import { IMPORT_PREDICT, PIPELINE_BLOCKS, installPipelineApi, present } from "../helpers/pipeline";
import { stubFlowDom } from "../helpers/workflow";

/** The view over a canvas editor of the Import → Predict canvas. */
function Harness({ listView }: { listView: boolean }): ReactNode {
  const editing = useCanvasEditor({ opened: IMPORT_PREDICT, catalogue: PIPELINE_BLOCKS, readOnly: false });
  return <CanvasView projectId="demo" editing={editing} listView={listView} issues={new Map([["predict_1", 2]])} onQuickAdd={() => undefined} onDropBlock={() => undefined} />;
}

/** Renders the canvas or its list over the fake pipeline API. */
function renderView(listView: boolean) {
  stubFlowDom();
  installPipelineApi();
  return renderInRouter(
    <ReactFlowProvider>
      <Harness listView={listView} />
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
});
