import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useRegionNames } from "../../../../src/blocks/predict/results/useRegionNames";
import { requests } from "../../../helpers/api";
import { Providers } from "../../../helpers/render";
import { installRunDetailApi, projectClass } from "../../../helpers/runDetail";

const CLASSES = [{ ...projectClass("c1", "vehicle"), color: "#112233" }, projectClass("c2", "truck")];

describe("useRegionNames", () => {
  it("names the nodes of the run's workflow version and keeps the class colours that are set", async () => {
    installRunDetailApi();
    const { result } = renderHook(() => useRegionNames("demo", 3, CLASSES), { wrapper: Providers });
    await waitFor(() => expect(result.current.titles.get("nms")).toBe("Keep best"));
    expect(result.current.catalog.map((block) => block.type)).toEqual(["input", "nms", "output"]);
    expect([...result.current.colours]).toEqual([["c1", "#112233"]]);
  });

  it("asks for no version when the run used none", async () => {
    installRunDetailApi();
    const { result } = renderHook(() => useRegionNames("demo", null, []), { wrapper: Providers });
    await waitFor(() => expect(result.current.catalog).toHaveLength(3));
    expect(result.current.titles.size).toBe(0);
    expect(requests.some((request) => request.url.pathname.includes("/workflow/versions/"))).toBe(false);
  });
});
