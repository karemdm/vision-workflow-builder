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

  it("reports missing keys", () => {
    const onMissingKey = vi.fn();
    const instance = createI18n("en", { onMissingKey });
    instance.t("does.not.exist");
    expect(onMissingKey).toHaveBeenCalledWith("does.not.exist");
  });
});
