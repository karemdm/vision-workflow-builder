import { describe, expect, it, vi } from "vitest";
import { createI18n, detectLanguage, isLanguage } from "../../src/i18n/i18n";

describe("i18n", () => {
  it("detects Portuguese from any pt tag", () => {
    expect(detectLanguage("pt-BR")).toBe("pt");
    expect(detectLanguage("PT")).toBe("pt");
    expect(detectLanguage("en-US")).toBe("en");
    expect(detectLanguage("de")).toBe("en");
  });

  it("recognises supported languages", () => {
    expect(isLanguage("en")).toBe(true);
    expect(isLanguage("pt")).toBe(true);
    expect(isLanguage("fr")).toBe(false);
    expect(isLanguage(3)).toBe(false);
  });

  it("formats ICU plurals in both languages", () => {
    const en = createI18n("en");
    expect(en.t("activity.badge", { count: 0 })).toBe("no activities need attention");
    expect(en.t("activity.badge", { count: 1 })).toBe("1 activity needs attention");
    expect(en.t("activity.badge", { count: 3 })).toBe("3 activities need attention");
    const pt = createI18n("pt");
    expect(pt.t("activity.badge", { count: 2 })).toBe("2 atividades precisam de atenção");
  });

  it.each([
    ["en", { count: 0 }, "History (0 runs)"],
    ["en", { count: 1 }, "History (1 run)"],
    ["pt", { count: 0 }, "Histórico (0 execuções)"],
    ["pt", { count: 1 }, "Histórico (1 execução)"],
    ["pt", { count: 2 }, "Histórico (2 execuções)"],
  ] as const)("says the run history in %s for %j", (language, values, text) => {
    expect(createI18n(language).t("canvas.lastRun.history", values)).toBe(text);
  });

  it("keeps the task and the Data page words of the Import copy in Portuguese", () => {
    const pt = createI18n("pt");
    expect(pt.t("canvas.runErrors.task_not_found")).toContain("A task escolhida");
    expect(pt.t("canvas.fileErrors.run_output_not_deletable")).toContain("Apague a task na página Dados.");
    expect(pt.t("graph.list.free", { port: "predições" })).toBe("predições: sem conexão");
    expect(pt.t("settings.models.task")).toBe("Tipo de modelo");
    expect(pt.t("settings.classes.hint")).toContain("Predict");
    expect(pt.t("settings.classes.hint")).toContain("rótulos");
  });

  it("reports missing keys", () => {
    const onMissingKey = vi.fn();
    const instance = createI18n("en", { onMissingKey });
    instance.t("does.not.exist");
    expect(onMissingKey).toHaveBeenCalledWith("does.not.exist");
  });
});
