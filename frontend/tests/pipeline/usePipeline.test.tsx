import { act, renderHook, waitFor } from "@testing-library/react";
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
  useValidatePipeline,
} from "../../src/pipeline/usePipeline";
import { installFakeApi, requests } from "../helpers/api";
import { Providers } from "../helpers/render";
import { IMPORT_PREDICT, PIPELINE_BLOCKS, PIPELINE_STATE, installPipelineApi, pipelineVersion, pipelineVersionPage } from "../helpers/pipeline";

type Client = ReturnType<typeof createQueryClient>;

/** The numbers of the cached version list. */
const listed = (client: Client) => client.getQueryData<Paged<PipelineVersionSummary>>(pipelineKeys.versions("demo"))?.items.map((item) => item.number);

/** Whether a query of the client is marked stale. */
const isInvalidated = (client: Client, key: readonly unknown[]) => client.getQueryState(key)?.isInvalidated === true;

describe("pipelineKeys", () => {
  it("puts every project key under the project and names the latest version apart", () => {
    const keys = [pipelineKeys.versions("demo"), pipelineKeys.version("demo", null), pipelineKeys.version("demo", 2), pipelineKeys.save("demo"), pipelineKeys.run("demo"), pipelineKeys.state("demo")];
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
});
