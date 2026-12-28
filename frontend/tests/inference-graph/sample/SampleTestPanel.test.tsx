import { useState, type ReactNode } from "react";
import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { buildGraph } from "../../../src/inference-graph/graphModel";
import { lastSampleKey } from "../../../src/inference-graph/sample/lastSample";
import { SampleTestPanel } from "../../../src/inference-graph/sample/SampleTestPanel";
import type { GraphEditor } from "../../../src/inference-graph/useGraphEditor";
import type { WorkflowDocument } from "../../../src/inference-graph/workflowApi";
import { activity, installFakeApi, requests, type FakeRequest } from "../../helpers/api";
import { envelope, item, paged, task } from "../../helpers/data";
import { renderInRouter } from "../../helpers/render";
import { SAMPLE, sampleResult } from "../../helpers/sample";
import { CATALOG, CHAIN } from "../../helpers/workflow";

const OVERLAY = "/api/v1/predictions/t1/results/i1/overlay.png";

/** What the fake server answers to a start and to reading the activity. */
interface Server {
  start?: Response;
  status?: "waiting" | "running" | "done";
}

/** Installs the fake server: the start, the activity (done by default), its result, the cancel and the picker data. */
function installServer({ start, status = "done" }: Server = {}): void {
  installFakeApi((request: FakeRequest) => {
    const path = request.url.pathname;
    if (path.endsWith("/workflow/test")) {
      return start ?? Response.json(activity({ id: "t1", kind: "workflow.test", position: 1 }), { status: 202 });
    }
    if (path.endsWith("/cancel")) {
      return activity({ id: "t1", status: "cancelled" });
    }
    if (path.startsWith("/api/v1/activities/")) {
      return activity({ id: "t1", status });
    }
    if (path.includes("/results/")) {
      return sampleResult({}, { overlay: OVERLAY });
    }
    return path.endsWith("/tasks") ? paged([task()]) : paged([item({ id: "i9", source_name: "c.jpg" })]);
  });
}

/** The panel over a fake editor whose document an "edit" button changes. */
function Harness({ onSelect }: { onSelect: (selection: unknown) => void }): ReactNode {
  const [document, setDocument] = useState<WorkflowDocument>(CHAIN);
  const editor = { document, graph: buildGraph(document, CATALOG), setSelection: onSelect } as unknown as GraphEditor;
  const change = (): void => setDocument({ ...document, nodes: document.nodes.map((node) => (node.id === "n" ? { ...node, params: { iou: 0.3 } } : node)) });
  const move = (): void => setDocument({ ...document, nodes: document.nodes.map((node) => ({ ...node, ui: { x: 10, y: 20 } })) });
  return (
    <>
      <button type="button" onClick={change}>
        edit
      </button>
      <button type="button" onClick={move}>
        move
      </button>
      <SampleTestPanel editor={editor} projectId="demo" base={3} />
    </>
  );
}

/** Renders the panel, with the last tested item of the project remembered unless told otherwise. */
function renderPanel(remembered = true) {
  if (remembered) {
    localStorage.setItem(lastSampleKey("demo"), JSON.stringify(SAMPLE));
  }
  const onSelect = vi.fn();
  renderInRouter(<Harness onSelect={onSelect} />);
  return { onSelect, panel: screen.getByRole("region", { name: "Test on a sample" }) };
}

describe("SampleTestPanel", () => {
  it("runs the draft on the remembered image and shows every block and the output", async () => {
    installServer();
    const { panel, onSelect } = renderPanel();
    expect(within(panel).getByRole("status")).toHaveTextContent("Ready to run on this image.");
    fireEvent.click(within(panel).getByRole("button", { name: "Run test" }));
    expect(await within(panel).findByText("Finished in 2.4 sec")).toBeInTheDocument();
    const start = requests.find((request) => request.url.pathname.endsWith("/workflow/test"));
    expect(start?.body).toEqual({ document: CHAIN, item_id: "i1", base_number: 3 });
    const steps = within(within(panel).getByRole("list", { name: "Blocks in run order" })).getAllByRole("button");
    expect(steps.map((button) => button.textContent)).toEqual(["Class filterRan14 outputs · 20 ms", "Score and size filterCached20 ms", "NMSSkippedby Class filter"]);
    expect(await within(panel).findByRole("img", { name: /drawn on it/ })).toHaveAttribute("src", OVERLAY);
    fireEvent.click(within(panel).getByRole("button", { name: /^NMS/ }));
    expect(onSelect).toHaveBeenCalledWith({ nodes: new Set(["n"]), edges: new Set() });
    expect(within(panel).getByRole("button", { name: "Run again" })).toBeInTheDocument();
  });

  it("marks the test out of date after an edit to what runs, not after moving blocks", async () => {
    installServer();
    const { panel } = renderPanel();
    fireEvent.click(within(panel).getByRole("button", { name: "Run test" }));
    await within(panel).findByText("Finished in 2.4 sec");
    fireEvent.click(screen.getByRole("button", { name: "move" }));
    expect(within(panel).queryByText("Out of date")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "edit" }));
    expect(within(panel).getByText("Out of date")).toBeInTheDocument();
    expect(within(panel).getByRole("status")).toHaveTextContent("Finished in 2.4 sec The workflow changed since this test.");
  });

  it("shows the queue while waiting and cancels the test", async () => {
    installServer({ status: "waiting" });
    const { panel } = renderPanel();
    fireEvent.click(within(panel).getByRole("button", { name: "Run test" }));
    expect(await within(panel).findByText("Waiting in the cpu queue (1 ahead)")).toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: "Change image" })).toBeDisabled();
    fireEvent.click(within(panel).getByRole("button", { name: "Cancel" }));
    expect(await within(panel).findByText("Test cancelled.")).toBeInTheDocument();
    expect(requests.some((request) => request.method === "POST" && request.url.pathname === "/api/v1/activities/t1/cancel")).toBe(true);
  });

  it("explains a refused start", async () => {
    installServer({ start: envelope(422, "workflow_invalid", { issues: [{}] }) });
    const { panel } = renderPanel();
    fireEvent.click(within(panel).getByRole("button", { name: "Run test" }));
    expect(await within(panel).findByText("Fix the issues of the workflow before testing it.")).toBeInTheDocument();
  });

  it("asks for an image first, then remembers the one picked", async () => {
    installServer();
    const { panel } = renderPanel(false);
    expect(within(panel).getByRole("status")).toHaveTextContent("Pick an image to run the workflow on.");
    expect(within(panel).queryByRole("button", { name: "Run test" })).not.toBeInTheDocument();
    fireEvent.click(within(panel).getByRole("button", { name: "Pick an image" }));
    fireEvent.click(await screen.findByRole("radio", { name: "c.jpg" }));
    fireEvent.click(screen.getByRole("button", { name: "Use this image" }));
    expect(within(panel).getByText("c.jpg")).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem(lastSampleKey("demo")) ?? "{}")).toMatchObject({ id: "i9" });
  });

  it("hides and shows its body", () => {
    installServer();
    const { panel } = renderPanel();
    fireEvent.click(within(panel).getByRole("button", { name: "Hide the test on a sample" }));
    expect(within(panel).queryByRole("button", { name: "Run test" })).not.toBeInTheDocument();
    fireEvent.click(within(panel).getByRole("button", { name: "Show the test on a sample" }));
    expect(within(panel).getByRole("button", { name: "Run test" })).toBeVisible();
  });
});
