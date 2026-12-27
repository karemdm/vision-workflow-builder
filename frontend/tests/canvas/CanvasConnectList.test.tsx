import { act, renderHook, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { CanvasConnectDialog, canvasConnectList, canvasPortActions, linkReason } from "../../src/canvas/CanvasConnectList";
import { useCanvasEditor } from "../../src/canvas/useCanvasEditor";
import { createI18n } from "../../src/i18n/i18n";
import type { PipelineDocument } from "../../src/pipeline/pipelineApi";
import { Providers, renderWithProviders } from "../helpers/render";
import { IMPORT_PREDICT, PIPELINE_BLOCKS } from "../helpers/pipeline";

const t = createI18n("en").t;
const UNLINKED: PipelineDocument = { ...IMPORT_PREDICT, edges: [] };

/** Renders the canvas editor of a document. */
function renderEditor(opened: PipelineDocument) {
  return renderHook(() => useCanvasEditor({ opened, catalogue: PIPELINE_BLOCKS, readOnly: false }), { wrapper: Providers });
}

describe("linkReason", () => {
  it("names the kinds of a kind mismatch and words the other problems", () => {
    expect(linkReason({ ok: false, problem: "kind", sourceKind: "items", targetKind: "model" }, t)).toMatch(/^Needs .+; this is .+\.$/);
    expect(linkReason({ ok: false, problem: "loop" }, t)).toBe("This would make a loop.");
    expect(linkReason({ ok: false }, t)).toBe("The block catalogue does not know this port.");
  });
});

describe("canvasConnectList", () => {
  it("lists the ports a port can link to, with the reason of the refused ones", () => {
    const { result } = renderEditor(UNLINKED);
    const list = canvasConnectList(result.current, { endpoint: { node: "import_1", port: "items" }, side: "output" }, t);
    expect(list.title).toMatch(/^Connect .+ \(Import\) to…$/);
    expect(list.choices.find((choice) => choice.ok)?.endpoint).toEqual({ node: "predict_1", port: "items" });
    const refused = list.choices.find((choice) => !choice.ok);
    expect(refused?.endpoint).toEqual({ node: "predict_1", port: "model" });
    expect(refused?.reason).toMatch(/^Needs/);
    expect(list.current).toEqual([]);
  });

  it("leaves out the ports already linked and lists them as current connections", () => {
    const { result } = renderEditor(IMPORT_PREDICT);
    const list = canvasConnectList(result.current, { endpoint: { node: "predict_1", port: "items" }, side: "input" }, t);
    expect(list.choices.some((choice) => choice.endpoint.node === "import_1")).toBe(false);
    expect(list.current).toEqual([{ id: "e1", label: "Import › items" }]);
  });
});

describe("canvasPortActions", () => {
  it("answers the link check with its reason", () => {
    const { result } = renderEditor(UNLINKED);
    const actions = canvasPortActions(result.current, vi.fn(), t);
    expect(actions.check({ node: "import_1", port: "items" }, { node: "predict_1", port: "items" })).toEqual({ ok: true });
    expect(actions.check({ node: "import_1", port: "items" }, { node: "predict_1", port: "model" }).reason).toMatch(/^Needs/);
  });
});

describe("CanvasConnectDialog", () => {
  it("links in the direction of the opened port and disconnects a current link", async () => {
    const { result } = renderEditor(UNLINKED);
    const onClose = vi.fn();
    const { unmount } = renderWithProviders(<CanvasConnectDialog from={{ endpoint: { node: "predict_1", port: "items" }, side: "input" }} editing={result.current} onClose={onClose} />);
    await userEvent.click(screen.getByRole("button", { name: /^Import › items/ }));
    expect(result.current.document.edges).toMatchObject([{ source: { node: "import_1", port: "items" }, target: { node: "predict_1", port: "items" } }]);
    expect(onClose).toHaveBeenCalledOnce();
    unmount();
    renderWithProviders(<CanvasConnectDialog from={{ endpoint: { node: "import_1", port: "items" }, side: "output" }} editing={result.current} onClose={vi.fn()} />);
    await act(() => userEvent.click(screen.getByRole("button", { name: "Disconnect" })));
    expect(result.current.document.edges).toEqual([]);
  });
});
