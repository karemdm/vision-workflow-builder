import { afterEach, describe, expect, it, vi } from "vitest";
import { browserStorage } from "../../src/storage/browserStorage";

describe("browserStorage", () => {
  afterEach(() => vi.restoreAllMocks());

  it("gives the browser's local storage", () => {
    expect(browserStorage()).toBe(window.localStorage);
  });

  it("falls back to a working in-memory storage when reading localStorage throws", () => {
    vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });
    const storage = browserStorage();
    expect(storage.getItem("k")).toBeNull();
    storage.setItem("k", "v");
    expect(browserStorage().getItem("k")).toBe("v");
    storage.removeItem("k");
    expect(storage.getItem("k")).toBeNull();
  });
});
