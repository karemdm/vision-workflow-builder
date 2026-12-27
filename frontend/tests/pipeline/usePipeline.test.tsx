import type { ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { createQueryClient } from "../../src/app/queryClient";
import type { Paged } from "../../src/common/query/paging";
import type { PipelineVersionSummary } from "../../src/pipeline/pipelineApi";
import {
  cacheSavedPipelineVersion,
  pipelineKeys,
  usePipelineBlocks,
  usePipelineState,
  usePipelineVersion,
  usePipelineVersions,
  useSavePipeline,
  useValidatePipeline,
} from "../../src/pipeline/usePipeline";
import { installFakeApi, requests } from "../helpers/api";
import { envelope } from "../helpers/data";
import { Providers } from "../helpers/render";
import { IMPORT_PREDICT, PIPELINE_BLOCKS, PIPELINE_STATE, installPipelineApi, pipelineVersion, pipelineVersionPage } from "../helpers/pipeline";

type Client = ReturnType<typeof createQueryClient>;

/** A hook wrapper around one query client the test can read. */
const withClient = (client: Client) =>
  function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };

/** The numbers of the cached version list. */
const listed = (client: Client) => client.getQueryData<Paged<PipelineVersionSummary>>(pipelineKeys.versions("demo"))?.items.map((item) => item.number);

/** Whether a query of the client is marked stale. */
const isInvalidated = (client: Client, key: readonly unknown[]) => client.getQueryState(key)?.isInvalidated === true;

describe("pipelineKeys", () => {
  it("puts every project key under the project and names the latest version apart", () => {
    const keys = [pipelineKeys.versions("demo"), pipelineKeys.version("demo", null), pipelineKeys.version("demo", 2), pipelineKeys.save("demo"), pipelineKeys.state("demo")];
    expect(keys.every((key) => key.slice(0, 2).join() === pipelineKeys.project("demo").join())).toBe(true);
    expect(keys.slice(1, 3)).toEqual([
      ["pipeline", "demo", "version", "latest"],
      ["pipeline", "demo", "version", 2],
    ]);
  });
});

describe("pipeline queries", () => {
  it("load the catalogue, the version list, a version and the block states", async () => {
    installPipelineApi({ versions: { "2": pipelineVersion(2) }, list: pipelineVersionPage(2, 1) });
    const { result } = renderHook(
      () => ({ blocks: usePipelineBlocks(), versions: usePipelineVersions("demo"), version: usePipelineVersion("demo", 2), state: usePipelineState("demo") }),
      { wrapper: Providers },
    );
    await waitFor(() => expect(result.current.blocks.data).toEqual(PIPELINE_BLOCKS));
    await waitFor(() => expect(result.current.versions.data?.total).toBe(2));
    await waitFor(() => expect(result.current.version.data?.number).toBe(2));
    await waitFor(() => expect(result.current.state.data).toEqual(PIPELINE_STATE));
  });

  it("does not retry a missing version", async () => {
    installPipelineApi();
    const { result } = renderHook(() => usePipelineVersion("demo", null), { wrapper: Providers });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(requests).toHaveLength(1);
  });

  it("validates a draft", async () => {
    installFakeApi(() => ({ valid: true, issues: [] }));
    const { result } = renderHook(() => useValidatePipeline("demo"), { wrapper: Providers });
    await expect(act(() => result.current.mutateAsync(IMPORT_PREDICT))).resolves.toEqual({ valid: true, issues: [] });
  });
});

describe("saving", () => {
  it("caches a saved version as the latest and first in the list, once, and refetches the states", () => {
    installPipelineApi();
    const client = createQueryClient();
    client.setQueryData(pipelineKeys.versions("demo"), pipelineVersionPage(3, 2));
    client.setQueryData(pipelineKeys.state("demo"), PIPELINE_STATE);
    cacheSavedPipelineVersion(client, "demo", pipelineVersion(4));
    cacheSavedPipelineVersion(client, "demo", pipelineVersion(4));
    expect(client.getQueryData(pipelineKeys.version("demo", null))).toEqual(pipelineVersion(4));
    expect(client.getQueryData(pipelineKeys.version("demo", 4))).toEqual(pipelineVersion(4));
    expect(listed(client)).toEqual([4, 3, 2]);
    expect(client.getQueryData<Paged<PipelineVersionSummary>>(pipelineKeys.versions("demo"))?.items[0]).not.toHaveProperty("document");
    expect(isInvalidated(client, pipelineKeys.state("demo"))).toBe(true);
  });

  it("saves through the mutation and caches the answer", async () => {
    installFakeApi(() => Response.json(pipelineVersion(1), { status: 201 }));
    const client = createQueryClient();
    const { result } = renderHook(() => useSavePipeline("demo"), { wrapper: withClient(client) });
    await act(() => result.current.mutateAsync({ document: IMPORT_PREDICT, base_number: null }));
    expect(client.getQueryData(pipelineKeys.version("demo", null))).toEqual(pipelineVersion(1));
  });

  it.each([
    ["a conflict refetches the latest version and the list", envelope(409, "pipeline_version_conflict", { latest_number: 5 }), true],
    ["another refusal leaves them", envelope(422, "pipeline_invalid", { issues: [] }), false],
  ])("%s", async (_case, answer, refetched) => {
    installFakeApi(() => answer);
    const client = createQueryClient();
    client.setQueryData(pipelineKeys.version("demo", null), pipelineVersion(3));
    client.setQueryData(pipelineKeys.versions("demo"), pipelineVersionPage(3));
    const { result } = renderHook(() => useSavePipeline("demo"), { wrapper: withClient(client) });
    await act(() => result.current.mutateAsync({ document: IMPORT_PREDICT, base_number: 3 }).catch(() => undefined));
    expect(isInvalidated(client, pipelineKeys.version("demo", null))).toBe(refetched);
    expect(isInvalidated(client, pipelineKeys.versions("demo"))).toBe(refetched);
    expect(client.getQueryData(pipelineKeys.version("demo", null))).toEqual(pipelineVersion(3));
  });
});
