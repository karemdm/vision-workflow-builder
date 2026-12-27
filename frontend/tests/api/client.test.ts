import { describe, expect, it, vi } from "vitest";
import { ApiError, apiAnswer, apiRequest } from "../../src/api/client";
import { installFakeApi, requests } from "../helpers/api";

/**
 * Runs a request that must fail and returns its error.
 * @param path - Route to call.
 * @returns The ApiError.
 */
async function failure(path = "/x"): Promise<ApiError> {
  const error: unknown = await apiRequest(path).catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(ApiError);
  return error as ApiError;
}

describe("apiRequest", () => {
  it("calls the route below the API prefix and returns the JSON body", async () => {
    installFakeApi(() => ({ ok: true }));
    await expect(apiRequest("/health")).resolves.toEqual({ ok: true });
    expect(requests[0]?.url.pathname).toBe("/api/v1/health");
  });

  it("gives the success status with the body when asked", async () => {
    installFakeApi(() => Response.json({ id: "v4" }, { status: 201 }));
    await expect(apiAnswer("/x", { method: "POST" }, {})).resolves.toEqual({ status: 201, body: { id: "v4" } });
  });

  it("returns no body for an empty 204 answer", async () => {
    installFakeApi(() => new Response(null, { status: 204 }));
    await expect(apiAnswer("/x", { method: "DELETE" })).resolves.toEqual({ status: 204, body: undefined });
  });

  it("sends a JSON body with its content type", async () => {
    const fetchSpy = vi.fn(() => Promise.resolve(Response.json({})));
    vi.stubGlobal("fetch", fetchSpy);
    await apiRequest("/x", { method: "PATCH" }, { position: 2 });
    const init = (fetchSpy.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(new Headers(init.headers).get("Content-Type")).toBe("application/json");
    expect(init.body).toBe('{"position":2}');
  });

  it("turns the error envelope into an ApiError", async () => {
    const envelope = { code: "activity_not_found", detail: "no such activity", params: { id: "a1" } };
    installFakeApi(() => Response.json(envelope, { status: 404 }));
    const error = await failure();
    expect([error.status, error.code, error.message, error.params]).toEqual([404, "activity_not_found", "no such activity", { id: "a1" }]);
  });

  it("names the status when the error body is not an envelope", async () => {
    installFakeApi(() => new Response("oops", { status: 502, statusText: "Bad Gateway" }));
    const error = await failure();
    expect([error.code, error.message]).toEqual(["http_502", "Bad Gateway"]);
  });

  it.each([
    [new TypeError("Failed to fetch"), "Failed to fetch"],
    ["offline", "offline"],
  ])("reports an unreachable server as status 0 (%s)", async (reason, message) => {
    vi.stubGlobal("fetch", () => Promise.reject(reason as Error));
    const error = await failure();
    expect([error.status, error.code, error.message]).toEqual([0, "network_error", message]);
  });
});
