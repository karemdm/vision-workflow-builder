import { describe, expect, it } from "vitest";
import { createI18n } from "../../src/i18n/i18n";
import { buildGraph, type PortView } from "../../src/inference-graph/graphModel";
import {
  blockTypeName,
  categoryName,
  connectReason,
  copyLabels,
  joinList,
  linkText,
  nodeMeta,
  nodeTitle,
  portLabel,
  portTooltip,
  titlesOf,
} from "../../src/inference-graph/nodeText";
import { CATALOG, block, node, workflowDocument } from "../helpers/workflow";

const en = createI18n("en").t;

const [known, labelled, missing, entry] = buildGraph(
  workflowDocument([node("k", "nms@1"), node("l", "class_filter@1", { ui: { label: "Cars only" } }), node("m", "slice@2"), node("e", "input@1")]),
  [...CATALOG, block({ type: "input", category: "input", inputs: [] })],
).nodes;

/** A port with defaults. */
function port(overrides: Partial<PortView> = {}): PortView {
  return { name: "detections", kind: "detections", required: true, links: [], ...overrides };
}

describe("node names", () => {
  it.each([
    ["a catalog block", known, "NMS", "NMS", "Logic", "NMS · Logic"],
    ["a labelled block", labelled, "Cars only", "Class filter", "Logic", "Class filter · Logic"],
    ["a missing block", missing, "slice", "Unknown block: slice@2", "Other", "Unknown block: slice@2"],
    ["a block named like its category", entry, "Input", "Input", "Input", "Input"],
  ])("names %s", (_name, view, title, type, category, meta) => {
    expect(view && [nodeTitle(view, en), blockTypeName(view, en), categoryName(view, en), nodeMeta(view, en)]).toEqual([title, type, category, meta]);
  });

  it("leaves out a category that repeats the type in pt too", () => {
    expect(entry && nodeMeta(entry, createI18n("pt").t)).toBe("Entrada");
  });

  it("lists every title by node id", () => {
    expect(titlesOf([known, labelled].filter((view) => view !== undefined), en)).toEqual({ k: "NMS", l: "Cars only" });
  });

  it("titles copies after their original, numbered when the title is taken", () => {
    const views = buildGraph(workflowDocument([node("a", "nms@1"), node("b", "nms@1", { ui: { label: "NMS (copy)" } }), node("c", "class_filter@1")]), CATALOG).nodes;
    expect(copyLabels(views, new Set(["a", "c"]), en)).toEqual(new Map([["a", "NMS (copy 2)"], ["c", "Class filter (copy)"]]));
  });
});

describe("linkText and joinList", () => {
  it("names the far end by title, or by id when it has none", () => {
    expect(linkText({ node: "k", port: "detections" }, { k: "NMS" }, en)).toBe("NMS › detections");
    expect(linkText({ node: "x", port: "p" }, {}, en)).toBe("x › p");
  });

  it.each([
    ["en", "conjunction", "a, b, and c"],
    ["pt", "conjunction", "a, b e c"],
    ["en", "unit", "a, b, c"],
    ["pt", "unit", "a, b, c"],
  ] as const)("joins a list in %s as a %s", (language, type, text) => {
    expect(joinList(["a", "b", "c"], language, type)).toBe(text);
  });
});

describe("portTooltip", () => {
  it.each([
    [port(), "input", "detections — boxes with class and score. Required."],
    [port({ name: "when", kind: "boolean", required: false }), "input", "boolean — yes or no, to run a block or skip it. Optional."],
    [port(), "output", "detections — boxes with class and score."],
    [port({ kind: "unknown" }), "output", "unknown type — block not installed, so the port kind is not known."],
    [port({ kind: "unknown", required: null }), "input", "unknown type — block not installed, so the port kind is not known."],
    [port({ kind: "point_cloud" }), "output", "point_cloud — block not installed, so the port kind is not known."],
  ] as const)("describes %j as %s", (value, side, text) => {
    expect(portTooltip(value, side, en)).toBe(text);
  });
});

describe("portLabel", () => {
  const titles = { a: "Class filter", b: "NMS" };
  const links = [
    { node: "a", port: "detections" },
    { node: "b", port: "detections" },
  ];

  it.each([
    [port(), "input", "detections input (detections), not connected"],
    [port({ links }), "output", "detections output (detections), connected to Class filter › detections and NMS › detections"],
  ] as const)("names %j as %s", (value, side, text) => {
    expect(portLabel(value, side, titles, en, "en")).toBe(text);
  });
});

describe("connectReason", () => {
  it.each([
    [{ ok: false, problem: "kind", sourceKind: "image", targetKind: "detections" }, "Needs detections; this is image."],
    [{ ok: false, problem: "loop" }, "This would make a loop."],
    [{ ok: false, problem: "self" }, "A block cannot connect to itself."],
    [{ ok: false }, "The block catalog does not know this port."],
  ] as const)("explains %j", (check, text) => {
    expect(connectReason(check, en)).toBe(text);
  });
});
