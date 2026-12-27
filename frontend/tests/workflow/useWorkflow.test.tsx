import type { ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { createQueryClient } from "../../src/app/queryClient";
import {
  cacheSavedVersion,
  useBlockCatalog,
  useSaveWorkflow,
  useWorkflowVersion,
  useWorkflowVersions,
  workflowKeys,
} from "../../src/workflow/useWorkflow";
import type { Paged } from "../../src/common/query/paging";
import type { WorkflowVersionSummary } from "../../src/workflow/workflowApi";
import { installFakeApi, requests } from "../helpers/api";
import { Providers } from "../helpers/render";
import { CATALOG, CHAIN, installWorkflowApi, versionPage, workflowVersion } from "../helpers/workflow";

/** The numbers of the cached version list. */
const listed = (client: ReturnType<typeof createQueryClient>) =>
  client.getQueryData<Paged<WorkflowVersionSummary>>(workflowKeys.versions("demo"))?.items.map((item) => item.number);

describe("workflowKeys", () => {
  it("names the latest version apart from numbered ones", () => {
    expect([workflowKeys.version("demo", null), workflowKeys.version("demo", 2)]).toEqual([
      ["workflow", "demo", "version", "latest"],
      ["workflow", "demo", "version", 2],
    ]);
  });
});

describe("workflow hooks", () => {
  it("load the version, the version list and the catalog", async () => {
    installWorkflowApi({ versions: { "2": workflowVersion(2) }, list: versionPage(2, 1) });
    const { result } = renderHook(
      () => ({ version: useWorkflowVersion("demo", 2), versions: useWorkflowVersions("demo"), blocks: useBlockCatalog() }),
      { wrapper: Providers },
    );
    await waitFor(() => expect(result.current.blocks.data).toEqual(CATALOG));
    await waitFor(() => expect(result.current.version.data?.number).toBe(2));
    await waitFor(() => expect(result.current.versions.data?.total).toBe(2));
  });

  it("does not retry a missing version", async () => {
    installWorkflowApi();
    const { result } = renderHook(() => useWorkflowVersion("demo", null), { wrapper: Providers });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(requests).toHaveLength(1);
  });
});

describe("saving", () => {
  it("caches a saved version as the latest and first in the list, once", () => {
    installWorkflowApi({ list: versionPage(4, 3, 2) });
    const client = createQueryClient();
    client.setQueryData(workflowKeys.versions("demo"), versionPage(3, 2));
    cacheSavedVersion(client, "demo", workflowVersion(4));
    expect(client.getQueryData(workflowKeys.version("demo", null))).toEqual(workflowVersion(4));
    expect(client.getQueryData(workflowKeys.version("demo", 4))).toEqual(workflowVersion(4));
    expect(listed(client)).toEqual([4, 3, 2]);
    expect(client.getQueryData<Paged<WorkflowVersionSummary>>(workflowKeys.versions("demo"))?.items[0]).not.toHaveProperty("document");
    cacheSavedVersion(client, "demo", workflowVersion(4));
    expect(listed(client)).toEqual([4, 3, 2]);
  });

  it("waits for onSaved before the saved version is cached, so the editor can clear its draft and move the URL first", async () => {
    installFakeApi(() => Response.json(workflowVersion(4), { status: 201 }));
    const client = createQueryClient();
    const latestWhenSaved: unknown[] = [];
    const onSaved = vi.fn(async () => {
      await Promise.resolve();
      latestWhenSaved.push(client.getQueryData(workflowKeys.version("demo", null)));
    });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => useSaveWorkflow("demo", onSaved), { wrapper });
    await act(() => result.current.mutateAsync({ document: CHAIN, base_number: 3 }));
    expect(onSaved).toHaveBeenCalledWith({ version: workflowVersion(4), created: true });
    expect(latestWhenSaved).toEqual([undefined]);
    expect(client.getQueryData(workflowKeys.version("demo", null))).toEqual(workflowVersion(4));
  });
});
