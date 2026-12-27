import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useToast } from "../../../src/common/ui/ToastContext";

describe("useToast", () => {
  it("fails outside the provider", () => {
    expect(() => renderHook(() => useToast())).toThrow("ToastProvider");
  });
});
