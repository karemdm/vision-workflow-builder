import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { inspectorKeys, useLiveIssues, useModelPages, useModelState, useProjectClasses } from "../../../src/inference-graph/inspector/useInspectorData";
import type { WorkflowDocument } from "../../../src/inference-graph/workflowApi";
import { requests } from "../../helpers/api";
import { catalogClass, installInspectorApi, model } from "../../helpers/inspector";
import { Providers } from "../../helpers/render";
import { CHAIN, node, workflowDocument } from "../../helpers/workflow";

const ISSUE = { code: "workflow_empty_class_set", message: "empty", node_id: "f" };

/** Renders the live check of a document that can change. */
function renderLive(projectId = "demo") {
  return renderHook(({ document }: { document: WorkflowDocument }) => useLiveIssues(projectId, document, CHAIN), {
    wrapper: Providers,
    initialProps: { document: CHAIN },
  });
}

const validations = () => requests.filter((request) => request.url.pathname.endsWith("/validate"));

describe("useInspectorData", () => {
  it("loads the model pages only when asked, and the classes of a project", async () => {
    installInspectorApi({ models: [model()], classes: [catalogClass("c1", "car")] });
    const { result } = renderHook(() => ({ models: useModelPages("", true), off: useModelPages("x", false), classes: useProjectClasses("demo"), none: useProjectClasses("") }), {
      wrapper: Providers,
    });
    await waitFor(() => expect(result.current.models.data?.pages[0]?.items).toHaveLength(1));
    await waitFor(() => expect(result.current.classes.data?.[0]?.name).toBe("car"));
    expect(result.current.off.fetchStatus).toBe("idle");
    expect(result.current.none.fetchStatus).toBe("idle");
    expect(inspectorKeys.classes("demo")).toEqual(["projects", "demo", "classes"]);
  });

  it.each([
    { id: "m1", chosen: "yolo-cars", missing: false },
    { id: "gone", chosen: undefined, missing: true },
    { id: "", chosen: undefined, missing: false },
  ])("reads the chosen model $id by id, and an unknown id as missing", async ({ id, chosen, missing }) => {
    installInspectorApi({ models: [model()] });
    const { result } = renderHook(() => useModelState(id, true), { wrapper: Providers });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current).toMatchObject({ chosen: chosen === undefined ? undefined : { name: chosen }, missing, failed: false, anyImported: true });
  });

  it("checks nothing before the first edit", async () => {
    installInspectorApi();
    const { result } = renderLive();
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(validations()).toEqual([]);
    expect(result.current).toEqual({ issues: [], checked: false });
  });

  it("checks the newest document once after quick edits, and keeps the issues when a later check fails", async () => {
    let fail = false;
    installInspectorApi({
      validate: () => {
        if (fail) {
          throw new Error("down");
        }
        return { valid: false, issues: [ISSUE] };
      },
    });
    const { result, rerender } = renderLive();
    const first = workflowDocument([node("a")]);
    const second = workflowDocument([node("a"), node("b")]);
    rerender({ document: first });
    rerender({ document: second });
    await waitFor(() => expect(result.current.checked).toBe(true));
    expect(validations()).toHaveLength(1);
    expect(validations()[0]?.body).toEqual({ document: second });
    expect(result.current.issues).toEqual([ISSUE]);
    fail = true;
    rerender({ document: first });
    await waitFor(() => expect(validations()).toHaveLength(2));
    expect(result.current.issues).toEqual([ISSUE]);
  });

  it("checks nothing without a project", async () => {
    installInspectorApi();
    const { rerender } = renderLive("");
    rerender({ document: workflowDocument() });
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(validations()).toEqual([]);
  });
});
