import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useBlockCatalog, useWorkflowVersion, useWorkflowVersions, workflowKeys } from "../../src/workflow/useWorkflow";
import { requests } from "../helpers/api";
import { Providers } from "../helpers/render";
import { CATALOG, installWorkflowApi, versionPage, workflowVersion } from "../helpers/workflow";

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
