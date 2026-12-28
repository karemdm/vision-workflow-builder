import { describe, expect, it } from "vitest";
import { buildGraph } from "../../../src/inference-graph/graphModel";
import { classNamer, inCatalogOrder, upstreamClasses } from "../../../src/inference-graph/inspector/upstreamClasses";
import { BUILTINS, catalogClass } from "../../helpers/inspector";
import { edge, node, workflowDocument } from "../../helpers/workflow";

const catalog = [catalogClass("c1", "car", 0), catalogClass("c2", "truck", 1), catalogClass("c3", "bus", 2)];

describe("upstreamClasses", () => {
  it("collects the class sets of every model block upstream, through other blocks", () => {
    const graph = buildGraph(
      workflowDocument(
        [
          node("a", "detect@1", { class_set: ["c2"] }),
          node("b", "detect@1", { class_set: ["c1", null, "c2"] }),
          node("n", "nms@1"),
          node("f", "class_filter@1"),
          node("x", "detect@1", { class_set: ["c3"] }),
        ],
        [edge("a", "n"), edge("b", "n"), edge("n", "f")],
      ),
      BUILTINS,
    );
    expect(upstreamClasses(graph, "f")).toEqual({ hasSlot: true, ids: new Set(["c2", "c1"]) });
    expect(upstreamClasses(graph, "a")).toEqual({ hasSlot: false, ids: new Set() });
  });

  it("orders ids as the catalog does, unknown ones last, and names them", () => {
    expect(inCatalogOrder(["zz", "c3", "c1"], catalog)).toEqual(["c1", "c3", "zz"]);
    const name = classNamer(catalog);
    expect(name("c2")).toBe("truck");
    expect(name("zz")).toBe("zz");
  });
});
