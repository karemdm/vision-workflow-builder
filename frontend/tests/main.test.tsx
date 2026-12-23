import { act, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  document.body.innerHTML = "";
  vi.resetModules();
});

describe("main", () => {
  it("starts the app in #root with the stored preferences", async () => {
    localStorage.setItem("vwb.preferences", JSON.stringify({ theme: "dark", language: "en" }));
    const root = document.createElement("div");
    root.id = "root";
    document.body.append(root);
    await act(async () => {
      await import("../src/main");
    });
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(await screen.findByRole("heading", { level: 1, name: "Projects" })).toBeInTheDocument();
  });

  it("does nothing without #root", async () => {
    await import("../src/main");
    expect(document.body.children).toHaveLength(0);
  });
});
