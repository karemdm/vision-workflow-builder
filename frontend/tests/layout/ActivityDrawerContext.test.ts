import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useActivityDrawer } from "../../src/layout/ActivityDrawerContext";

describe("useActivityDrawer", () => {
  it("fails outside the shell", () => {
    expect(() => renderHook(() => useActivityDrawer())).toThrow("AppShell");
  });
});
