import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { GraphListView, paramText } from "../../src/workflow/GraphListView";
import { buildGraph } from "../../src/workflow/graphModel";
import { renderWithProviders } from "../helpers/render";
import { CATALOG, CHAIN, edge, node, workflowDocument } from "../helpers/workflow";

describe("paramText", () => {
  it.each([
    ["car", "car"],
    [0.5, "0.5"],
    [["a", "b"], '["a","b"]'],
    [{ keep: true }, '{"keep":true}'],
  ])("writes %j as %s", (value, text) => {
    expect(paramText(value)).toBe(text);
  });
});

describe("GraphListView", () => {
  it("lists the blocks in run order with their connections and parameters", () => {
    const document = workflowDocument(
      [...CHAIN.nodes.slice(1), node("f", "class_filter@1", { params: { mode: "keep", classes: ["car"] } })],
      CHAIN.edges,
    );
    renderWithProviders(<GraphListView graph={buildGraph(document, CATALOG)} />);
    const list = screen.getByRole("region", { name: "Blocks in run order" });
    const items = within(list).getAllByRole("listitem");
    expect(items.map((item) => within(item).getByRole("heading", { level: 3 }).textContent)).toEqual([
      "1. Class filter — Class filter",
      "2. Score and size filter — Score and size filter",
      "3. NMS — NMS",
    ]);
    const [first, middle, last] = items;
    expect(first).toHaveTextContent("Inputs: detections not connected.");
    expect(first).toHaveTextContent("Outputs: detections to Score and size filter › detections.");
    expect(within(first as HTMLElement).getByText("mode").nextElementSibling).toHaveTextContent("keep");
    expect(within(first as HTMLElement).getByText("classes").nextElementSibling).toHaveTextContent('["car"]');
    expect(middle).toHaveTextContent("Inputs: detections from Class filter › detections.");
    expect(last).toHaveTextContent("Outputs: detections not connected.");
    expect(last).toHaveTextContent("Every parameter has its default value.");
  });

  it("says none for a block without connected or required ports, and marks a missing block", () => {
    const document = workflowDocument([node("a", "slice@1"), node("b", "nms@1")], [edge("a", "b", "tiles")]);
    renderWithProviders(<GraphListView graph={buildGraph(document, CATALOG)} />);
    const [slice] = screen.getAllByRole("listitem");
    expect(slice).toHaveClass("wf-list__item--missing");
    expect(slice).toHaveTextContent("1. slice — Unknown block: slice@1");
    expect(slice).toHaveTextContent("Inputs: none.");
  });
});
