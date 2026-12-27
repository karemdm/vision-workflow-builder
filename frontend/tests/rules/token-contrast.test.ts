// @vitest-environment node
import { describe, expect, it } from "vitest";
import { SRC_ROOT, readText } from "../helpers/files";

/** Non-text roles of the workflow canvas that must reach 3:1 (WCAG 1.4.11). */
const CANVAS_ROLES = ["--edge", "--port-pixels", "--port-regions", "--port-labels", "--port-values", "--port-report", "--border-control"];

/** Block states of 12 section 1.6; each has a --state-<name>-fg and --state-<name>-bg pair (StatusChip text on chip). */
const STATES = ["never-run", "up-to-date", "stale", "queued", "waiting-deps", "running", "waiting-user", "done", "failed", "cancelled", "output-removed"];

/** Backgrounds those roles are drawn on. */
const BACKGROUNDS = ["--bg-surface", "--bg-canvas"];

const tokens = readText(SRC_ROOT, "styles/tokens.css").replaceAll("\r\n", "\n");

/** Hex value of every primitive. */
const primitives = new Map([...tokens.matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6});/gi)].map((match) => [match[1], match[2]] as const));

/** Light and dark primitive of every `light-dark(var(--a), var(--b))` role in a block of the file. */
function rolesOf(block: string): Map<string, [string, string]> {
  const found = [...block.matchAll(/(--[\w-]+):\s*light-dark\(var\((--[\w-]+)\),\s*var\((--[\w-]+)\)\);/g)];
  return new Map(found.map((match) => [match[1] ?? "", [match[2] ?? "", match[3] ?? ""]]));
}

/** The text of the rule block that starts with a marker. */
function blockAfter(marker: string): string {
  const start = tokens.indexOf(marker);
  return tokens.slice(start, tokens.indexOf("\n}", start));
}

const standard = rolesOf(blockAfter(":root {\n  color-scheme"));
const highContrast = new Map([...standard, ...rolesOf(blockAfter(':root[data-contrast="more"] {'))]);

/** Relative luminance of a hex colour (WCAG 2.2). */
function luminance(hex: string): number {
  const channels = [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16) / 255);
  const [r = 0, g = 0, b = 0] = channels.map((value) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Contrast ratio of two hex colours. */
function contrast(first: string, second: string): number {
  const [high, low] = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return ((high ?? 0) + 0.05) / ((low ?? 0) + 0.05);
}

/** The hex value of a role on one side of the theme. */
function valueOf(roles: Map<string, [string, string]>, role: string, side: 0 | 1): string {
  const primitive = roles.get(role)?.[side] ?? "";
  return primitives.get(primitive) ?? "";
}

const cases = (["standard", "high contrast"] as const).flatMap((mode) =>
  (["light", "dark"] as const).flatMap((theme) =>
    CANVAS_ROLES.flatMap((role) => BACKGROUNDS.map((background) => [mode, theme, role, background] as const)),
  ),
);

const stateCases = (["standard", "high contrast"] as const).flatMap((mode) =>
  (["light", "dark"] as const).flatMap((theme) => STATES.map((state) => [mode, theme, state] as const)),
);

describe("token contrast", () => {
  it("reads the roles of the file", () => {
    expect(valueOf(standard, "--bg-surface", 0)).toBe("#ffffff");
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21);
  });

  it.each(cases)("%s %s: %s on %s is at least 3:1", (mode, theme, role, background) => {
    const roles = mode === "standard" ? standard : highContrast;
    const side = theme === "light" ? 0 : 1;
    const foreground = valueOf(roles, role, side);
    const behind = valueOf(roles, background, side);
    expect(foreground).toMatch(/^#/);
    expect(behind).toMatch(/^#/);
    expect(contrast(foreground, behind)).toBeGreaterThanOrEqual(3);
  });

  it.each(stateCases)("%s %s: state chip %s text is at least 4.5:1 on its background", (mode, theme, state) => {
    const roles = mode === "standard" ? standard : highContrast;
    const side = theme === "light" ? 0 : 1;
    const foreground = valueOf(roles, `--state-${state}-fg`, side);
    const behind = valueOf(roles, `--state-${state}-bg`, side);
    expect(foreground).toMatch(/^#/);
    expect(behind).toMatch(/^#/);
    expect(contrast(foreground, behind)).toBeGreaterThanOrEqual(4.5);
  });
});
