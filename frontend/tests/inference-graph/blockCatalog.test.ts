import { Box, Funnel, Grid3x3, Layers, PaintBucket, Split, Tag, TextSearch } from "lucide-react";
import { describe, expect, it } from "vitest";
import { createI18n } from "../../src/i18n/i18n";
import {
  blockHelp,
  blockIcon,
  blockName,
  blocksAtLimit,
  categoryKey,
  fold,
  indexByRef,
  latestVersions,
  portFamily,
  searchCatalog,
} from "../../src/inference-graph/blockCatalog";
import { CATALOG, block, node } from "../helpers/workflow";

const en = createI18n("en").t;
const pt = createI18n("pt").t;

describe("categoryKey", () => {
  it.each([
    ["input", "input"],
    ["model", "models"],
    ["logic", "logic"],
    ["output", "output"],
    ["future", "other"],
    ["", "other"],
  ])("maps %j to %s", (category, key) => {
    expect(categoryKey(category)).toBe(key);
  });
});

describe("portFamily", () => {
  it.each([
    ["image", "pixels"],
    ["crops", "pixels"],
    ["detections", "regions"],
    ["semantic_mask", "labels"],
    ["boolean", "values"],
    ["report", "report"],
    ["point_cloud", "unknown"],
  ])("puts %s in %s", (kind, family) => {
    expect(portFamily(kind)).toBe(family);
  });
});

describe("blockIcon", () => {
  it.each([
    ["filter", Funnel],
    ["layers", Layers],
    ["grid-3x3", Grid3x3],
    ["split", Split],
    ["tag", Tag],
    ["paint-bucket", PaintBucket],
    ["text-search", TextSearch],
    ["rocket", Box],
  ])("finds %s", (name, icon) => {
    expect(blockIcon(name)).toBe(icon);
  });
});

describe("catalog indexes", () => {
  const blocks = [...CATALOG, block({ type: "nms", version: 2 })];

  it("indexes blocks by reference", () => {
    expect(indexByRef(blocks).get("nms@2")?.version).toBe(2);
  });

  it("keeps the newest version of each type", () => {
    expect(Object.fromEntries(latestVersions(blocks))).toEqual({ class_filter: 1, nms: 2, score_size_filter: 1 });
  });
});

describe("block names", () => {
  it.each([
    [en, "class_filter", "Class filter"],
    [pt, "class_filter", "Filtro de classe"],
    [pt, "score_size_filter", "Filtro de score e tamanho"],
    [pt, "nms", "NMS"],
  ])("names %s", (t, type, name) => {
    expect(blockName(block({ type }), t)).toBe(name);
  });

  it("falls back to the type and an empty purpose for a block without translations", () => {
    const future = block({ type: "tracker" });
    expect([blockName(future, en), blockHelp(future, en)]).toEqual(["tracker", ""]);
  });
});

describe("blocksAtLimit", () => {
  it("lists the blocks a workflow holds as many of as it may, counted per reference", () => {
    const blocks = [
      block({ type: "input", max_per_workflow: 1 }),
      block({ type: "input", version: 2, max_per_workflow: 1 }),
      block({ type: "nms", max_per_workflow: null }),
      block({ type: "class_filter", max_per_workflow: 2 }),
    ];
    const nodes = [node("a", "input@1"), node("b", "nms@1"), node("c", "nms@1"), node("d", "class_filter@1")];
    expect(Object.fromEntries(blocksAtLimit(blocks, nodes))).toEqual({ "input@1": 1 });
    expect(blocksAtLimit(blocks, []).size).toBe(0);
  });
});

describe("searchCatalog", () => {
  const blocks = [
    ...CATALOG,
    block({ type: "nms", version: 2 }),
    block({ type: "tiler", category: "preprocess", inputs: [{ name: "image", kind: "image", required: true }], outputs: [] }),
    block({ type: "mystery", category: "future" }),
  ];
  const refs = (query: string, t = en) => searchCatalog(blocks, query, t).map((group) => [group.category, group.blocks.map((entry) => entry.ref)]);

  it("groups the newest version of every block in heading order", () => {
    expect(refs("  ")).toEqual([
      ["preprocess", ["tiler@1"]],
      ["logic", ["class_filter@1", "score_size_filter@1", "nms@2"]],
      ["other", ["mystery@1"]],
    ]);
  });

  it.each([
    ["name", "class FILTER", en, ["class_filter@1"]],
    ["purpose without accents", "descarta deteccoes", pt, ["score_size_filter@1"]],
    ["port kind", "image", en, ["tiler@1"]],
  ])("matches a %s", (_what, query, t, expected) => {
    expect(refs(query, t).flatMap(([, found]) => found)).toEqual(expected);
  });

  it("ignores the gate every block has", () => {
    expect(refs("boolean")).toEqual([]);
  });
});

describe("fold", () => {
  it("lowers the text and drops its accents", () => {
    expect(fold("Detecções")).toBe("deteccoes");
  });
});
