import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { GraphListView } from "../../../src/graph/react/GraphListView";
import { createI18n } from "../../../src/i18n/i18n";
import { workflowPresenter } from "../../../src/inference-graph/BlockNode";
import { buildGraph } from "../../../src/inference-graph/graphModel";
import type { WorkflowDocument } from "../../../src/inference-graph/workflowApi";
import { graphModelOf } from "../../../src/inference-graph/workflowAdapter";
import { renderWithProviders } from "../../helpers/render";
import { CATALOG, CHAIN, edge, node, workflowDocument } from "../../helpers/workflow";

/** Renders the list of a workflow document with the workflow presenter, and each item body as "body of <id>". */
function renderList(document: WorkflowDocument) {
  const view = buildGraph(document, CATALOG);
  return renderWithProviders(
    <GraphListView graph={graphModelOf(view)} presenter={workflowPresenter(view, createI18n("en").t, "en")} renderItemBody={(entry) => <p>{`body of ${entry.id}`}</p>} />,
  );
}

describe("GraphListView", () => {
  it("lists the blocks in run order with their connections and the item body", () => {
    // The document lists the blocks out of run order.
    renderList(workflowDocument([...CHAIN.nodes].reverse(), CHAIN.edges));
    const list = screen.getByRole("region", { name: "Blocks in run order" });
    const items = within(list).getAllByRole("listitem");
    expect(items.map((item) => within(item).getByRole("heading", { level: 3 }).textContent)).toEqual([
      "1. Class filter",
      "2. Score and size filter",
      "3. NMS",
    ]);
    const [first, middle, last] = items;
    expect(first).toHaveTextContent("Inputs: detections not connected.");
    expect(first).toHaveTextContent("Outputs: detections to Score and size filter › detections.");
    expect(first).toHaveTextContent("body of f");
    expect(middle).toHaveTextContent("Inputs: detections from Class filter › detections.");
    expect(last).toHaveTextContent("Outputs: detections not connected.");
  });

  it("says a port by the name the presenter gives it", () => {
    const view = buildGraph(workflowDocument(CHAIN.nodes, CHAIN.edges), CATALOG);
    const base = workflowPresenter(view, createI18n("en").t, "en");
    renderWithProviders(<GraphListView graph={graphModelOf(view)} presenter={{ ...base, port: { ...base.port, name: (name) => `<${name}>` } }} />);
    const [first] = screen.getAllByRole("listitem");
    expect(first).toHaveTextContent("Outputs: <detections> to Score and size filter › <detections>.");
  });

  it("says none for a block without connected or required ports, and marks the presenter's modifier", () => {
    renderList(workflowDocument([node("a", "slice@1"), node("b", "nms@1")], [edge("a", "b", "tiles")]));
    const [slice] = screen.getAllByRole("listitem");
    expect(slice).toHaveClass("wf-list__item--missing");
    expect(slice).toHaveTextContent("1. slice — Unknown block: slice@1");
    expect(slice).toHaveTextContent("Inputs: none.");
  });
});
