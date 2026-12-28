import { describe, expect, it } from "vitest";
import {
  CATEGORIES,
  CATEGORY_ICONS,
  UNKNOWN_ICON,
  blockHelp,
  blockIcon,
  blockName,
  graphTitle,
  isCategory,
  keyLine,
  nodeTitle,
  portFamily,
  portName,
  staleText,
  summaryLine,
  typeName,
} from "../../src/canvas/canvasText";
import { buildCanvasGraph, type CanvasNode } from "../../src/canvas/canvasGraph";
import { createI18n } from "../../src/i18n/i18n";
import type { BlockStateEntry } from "../../src/pipeline/pipelineStateApi";
import { IMPORT_PREDICT, PIPELINE_BLOCKS, pipelineBlock } from "../helpers/pipeline";
import { projectModel } from "../helpers/settings";

const t = createI18n("en").t;
const pt = createI18n("pt").t;
const importBlock = pipelineBlock("import_data");
const predictBlock = pipelineBlock("predict");

/** A canvas node of a block with the given title and params. */
function entry(block: CanvasNode["block"], title: string | null = null, params: Record<string, unknown> = {}, ref = "import_data@1"): CanvasNode {
  return { node: { id: "n", block: ref, title, params, ui: {} }, block };
}

/** A block state with defaults. */
function state(overrides: Partial<BlockStateEntry>): BlockStateEntry {
  return { state: "up_to_date", stale_reasons: [], progress: null, eta_seconds: null, last_run: null, active_run_id: null, key_count: null, ...overrides };
}

describe("categories", () => {
  it("knows the six palette categories, each with an icon", () => {
    expect(CATEGORIES).toEqual(["data", "curation", "labeling", "inference", "datasets", "models"]);
    expect(Object.keys(CATEGORY_ICONS)).toEqual([...CATEGORIES]);
    expect(isCategory("data")).toBe(true);
    expect(isCategory("learning")).toBe(false);
  });

  it("gives a block the icon of its category and an unknown block the fallback", () => {
    expect(blockIcon(importBlock)).toBe(CATEGORY_ICONS.data);
    expect(blockIcon(undefined)).toBe(UNKNOWN_ICON);
    expect(blockIcon({ ...predictBlock, category: "learning" })).toBe(UNKNOWN_ICON);
  });
});

describe("block names", () => {
  it("translates the name and the sentence in both languages", () => {
    expect([blockName(importBlock, t), blockName(importBlock, pt), blockName(predictBlock, pt)]).toEqual(["Import", "Importar", "Predizer"]);
    expect(blockHelp(importBlock, t)).toContain("images");
  });

  it("falls back to the type for a name without a translation, and to nothing for a missing sentence", () => {
    const bare = { ...importBlock, type: "split", i18n: { name: "canvas.blocks.split.name", description: "canvas.blocks.split.description" } };
    expect(blockName(bare, t)).toBe("split");
    expect(blockHelp(bare, t)).toBe("");
  });
});

describe("node titles", () => {
  it("uses the title the user gave", () => {
    expect(nodeTitle(entry(importBlock, "  Site A "), 2, t)).toBe("Site A");
  });

  it.each([
    [1, "Import"],
    [2, "Import 2"],
  ])("names the %s. block of a type after the block", (ordinal, title) => {
    expect(nodeTitle(entry(importBlock), ordinal, t)).toBe(title);
  });

  it("says the type of a block that is not installed", () => {
    const gone = entry(undefined, null, {}, "gone@3");
    expect(nodeTitle(gone, 1, t)).toBe("gone@3");
    expect(typeName(gone, t)).toBe("Unknown block: gone@3");
    expect(typeName(gone, pt)).toBe("Bloco desconhecido: gone@3");
  });
});

describe("graphTitle", () => {
  it("names a block of a graph by its title and ordinal, and an unknown id by the id", () => {
    const graph = buildCanvasGraph(IMPORT_PREDICT, PIPELINE_BLOCKS);
    expect(graphTitle(graph, "predict_1", t)).toBe("Predict");
    expect(graphTitle(graph, "gone", t)).toBe("gone");
  });
});

describe("summaryLine", () => {
  it.each([
    [{ source_path: "D:/clips" }, "Import · D:/clips"],
    [{ source_path: null }, "Import"],
    [{ source_path: "   " }, "Import"],
    [{ source_path: { nested: true } }, "Import"],
    [{ source_path: "x".repeat(60) }, `Import · ${"x".repeat(40)}…`],
  ])("shows %j as %s", (params, line) => {
    expect(summaryLine(entry(importBlock, null, params), t)).toBe(line);
  });

  it("joins several parameters and reads numbers and booleans", () => {
    const block = { ...importBlock, summary_fields: ["count", "flag"] };
    expect(summaryLine(entry(block, null, { count: 7, flag: true }), t)).toBe("Import · 7 · true");
  });

  it("names the picked model and the saved item graph of a Predict block, never the model id", () => {
    const params = { model_id: "3f9a2c", graph: { mode: "version", number: 3 } };
    const models = [projectModel({ id: "3f9a2c", name: "Street detector" })];
    expect(summaryLine(entry(predictBlock, null, params, "predict@1"), t, { models })).toBe("Predict · Street detector · item graph v3");
  });

  it("is only the type for a block that is not installed", () => {
    expect(summaryLine(entry(undefined, null, { a: "b" }, "gone@1"), t)).toBe("Unknown block: gone@1");
  });
});

describe("ports", () => {
  it.each([
    ["items", "pixels"],
    ["dataset", "pixels"],
    ["findings", "labels"],
    ["metrics", "labels"],
    ["model", "values"],
    ["predictions", "regions"],
    ["tiles", "unknown"],
  ])("draws %s as %s", (kind, family) => {
    expect(portFamily(kind)).toBe(family);
  });

  it("translates the names of the six kinds and leaves other names as they are", () => {
    expect([portName("items", t), portName("items", pt), portName("findings", pt), portName("custom", pt)]).toEqual(["items", "itens", "achados", "custom"]);
  });
});

describe("keyLine", () => {
  it("says why a block needs a run", () => {
    expect(keyLine(state({ state: "stale", stale_reasons: ["params_changed", "upstream_ran"] }), t)).toBe("settings changed, a block before it ran again");
    expect(staleText(["adopted_run"], pt)).toBe("importado antes de o canvas existir");
  });

  it("says why a block failed, in words, and falls back to the server message", () => {
    const failed = (code: string) => state({ state: "failed", last_run: { id: "r", state: "failed", finished_at: null, error: { code, message: "Server says no", params: { block: "Import" } } } });
    expect(keyLine(failed("input_not_ready"), t)).toBe("Not run: the block Import before it has no output. Run that block first.");
    expect(keyLine(failed("brand_new_code"), t)).toBe("Server says no");
  });

  it("counts the items of a block, and is empty without a count or a state", () => {
    expect(keyLine(state({ key_count: 1 }), t)).toBe("1 item");
    expect(keyLine(state({ key_count: 240 }), pt)).toBe("240 itens");
    expect(keyLine(state({ key_count: null }), t)).toBe("");
    expect(keyLine(state({ state: "failed" }), t)).toBe("");
    expect(keyLine(undefined, t)).toBe("");
  });
});
