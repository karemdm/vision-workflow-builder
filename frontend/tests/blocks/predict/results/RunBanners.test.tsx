import { act, render, type RenderResult } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { RunBanners } from "../../../../src/blocks/predict/results/RunBanners";
import { run } from "../../../helpers/predict";
import { Providers } from "../../../helpers/render";
import { runSummary } from "../../../helpers/runDetail";

/** Renders with every provider, kept across rerenders. */
function renderWithProviders(node: ReactNode): RenderResult {
  return render(node, { wrapper: Providers });
}

/** The banner on screen, if any. */
function banner(): HTMLElement | null {
  return document.querySelector(".predict-banner");
}

describe("RunBanners", () => {
  it.each([
    [run({ status: "cancelled" }), "status", "Stopped. 60 images are done and kept."],
    [run({ status: "interrupted" }), "status", "Interrupted: the server stopped during this run. 60 images are done and kept"],
    [run({ status: "failed", error: { code: "x", message: "Model not found" } }), "alert", "This prediction failed: Model not found."],
    [run({ status: "failed" }), "alert", "This prediction failed. The results"],
  ])("tells the state of %o", (activity, role, text) => {
    renderWithProviders(<RunBanners run={activity} summary={runSummary()} />);
    expect(banner()).toHaveAttribute("role", role);
    expect(banner()).toHaveTextContent(text);
  });

  it("falls back to the run progress before the counts load, and says nothing while running", () => {
    const view = renderWithProviders(<RunBanners run={run({ status: "running", progress: 0.25 })} summary={undefined} />);
    expect(banner()).toBeNull();
    view.rerender(<RunBanners run={run({ status: "cancelled", progress: 0.25 })} summary={undefined} />);
    expect(banner()).toHaveTextContent("Stopped. 30 images");
  });

  it("congratulates only a run that finished while the page was open", () => {
    const summary = runSummary({ total: 120 });
    const done = run({ status: "done", created_at: "2026-12-26T10:00:00Z", updated_at: "2026-12-26T10:21:00Z" });
    const view = renderWithProviders(<RunBanners run={done} summary={summary} />);
    expect(banner()).toBeNull();
    view.rerender(<RunBanners run={run({ status: "running" })} summary={summary} />);
    act(() => view.rerender(<RunBanners run={done} summary={summary} />));
    expect(banner()).toHaveTextContent("Finished: 120 images in 21 min.");
  });
});
