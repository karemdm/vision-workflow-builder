import { renderHook, waitFor, act } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useTrashActions } from "../../../src/projects/trash/useTrashActions";
import { installFakeApi } from "../../helpers/api";
import { Providers } from "../../helpers/render";
import { envelope, project, trashed } from "../../helpers/projects";

describe("useTrashActions", () => {
  it("tracks the project being restored until the server answers", async () => {
    installFakeApi(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
      return project();
    });
    const { result } = renderHook(() => useTrashActions(), { wrapper: Providers });
    act(() => result.current.restore(trashed()));
    await waitFor(() => expect(result.current.restoringId).toBe("p1"));
    await waitFor(() => expect(result.current.restoringId).toBeNull());
    expect(result.current.clash).toBeNull();
  });

  it("opens a name clash with the suggestion, and closes it again", async () => {
    installFakeApi(() => envelope(409, "project_name_taken", { name: "Old street set", suggestion: "Old street set (2)" }));
    const { result } = renderHook(() => useTrashActions(), { wrapper: Providers });
    act(() => result.current.restore(trashed()));
    await waitFor(() => expect(result.current.clash).toEqual({ project: trashed(), suggestion: "Old street set (2)" }));
    act(() => result.current.closeClash());
    expect(result.current.clash).toBeNull();
  });
});
