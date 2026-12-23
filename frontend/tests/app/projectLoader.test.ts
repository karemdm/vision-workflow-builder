import { isRouteErrorResponse } from "react-router";
import { describe, expect, it } from "vitest";
import { projectLoader } from "../../src/app/projectLoader";

describe("projectLoader", () => {
  it("returns the project id", () => {
    expect(projectLoader({ params: { pid: "demo" } })).toEqual({ projectId: "demo" });
  });

  it("throws a 404 for an impossible id", () => {
    let thrown: unknown;
    try {
      projectLoader({ params: { pid: "bad id" } });
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeDefined();
    expect(isRouteErrorResponse(thrown) || (thrown as { init?: { status?: number } }).init?.status === 404).toBe(true);
  });
});
