import { describe, expect, it } from "vitest";
import { metaKey, readProjectDescription, saveProjectMeta, type MetaStorage } from "../../src/projects/projectMeta";

/** In-memory storage. */
function memory(initial: Record<string, string> = {}): MetaStorage & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => data[key] ?? null, setItem: (key, value) => {
      data[key] = value;
    },
  };
}

const failing: MetaStorage = {
  getItem: () => {
    throw new Error("blocked");
  },
  setItem: () => {
    throw new Error("full");
  },
};

describe("projectMeta", () => {
  it("keeps the details under the project's key and reads the description back", () => {
    const storage = memory();
    saveProjectMeta("p1", { description: "Parking lot", template: "detect" }, storage);
    expect(JSON.parse(storage.data[metaKey("p1")] ?? "")).toEqual({ description: "Parking lot", template: "detect" });
    expect(readProjectDescription("p1", storage)).toBe("Parking lot");
  });

  it.each([["nothing saved", {}], ["broken JSON", { [metaKey("p1")]: "{" }], ["no text description", { [metaKey("p1")]: '{"description":3}' }]])(
    "reads an empty description for %s",
    (_name, initial) => {
      expect(readProjectDescription("p1", memory(initial))).toBe("");
    },
  );

  it("ignores a storage that fails", () => {
    expect(() => saveProjectMeta("p1", { description: "", template: null }, failing)).not.toThrow();
    expect(readProjectDescription("p1", failing)).toBe("");
  });
});
