import type { ReactNode } from "react";
import { act, renderHook } from "@testing-library/react";
import { ReactFlowProvider } from "@xyflow/react";
import { describe, expect, it, vi } from "vitest";
import { useCanvasAdd } from "../../src/canvas/useCanvasAdd";
import { useCanvasEditor } from "../../src/canvas/useCanvasEditor";
import type { ConnectTarget } from "../../src/graph/react/ConnectDialog";
import { Providers } from "../helpers/render";
import { IMPORT_PREDICT, PIPELINE_BLOCKS, pipelineBlock } from "../helpers/pipeline";

/** The app providers around a React Flow store. */
function Wrapper({ children }: { children: ReactNode }) {
  return (
    <Providers>
      <ReactFlowProvider>{children}</ReactFlowProvider>
    </Providers>
  );
}

/** Renders the editor of the Import → Predict canvas with its add functions (no canvas element on screen). */
function renderAdder(openConnect: (target: ConnectTarget) => void = vi.fn()) {
  return renderHook(
    () => {
      const editing = useCanvasEditor({ opened: IMPORT_PREDICT, catalogue: PIPELINE_BLOCKS, readOnly: false });
      return { editing, adder: useCanvasAdd(editing, PIPELINE_BLOCKS, { current: null }, openConnect) };
    },
    { wrapper: Wrapper },
  );
}

describe("useCanvasAdd", () => {
  it("adds a dropped palette row at the drop point, and ignores a row the catalogue does not know", () => {
    const { result } = renderAdder();
    act(() => result.current.adder.drop("import_data@1", { x: 40, y: 200 }));
    expect(result.current.editing.document.nodes.at(-1)).toMatchObject({ block: "import_data@1", ui: { position: { x: 40, y: 200 } } });
    act(() => result.current.adder.drop("unknown@1", { x: 0, y: 0 }));
    expect(result.current.editing.document.nodes).toHaveLength(3);
  });

  it("opens the connect list of the first input when a block added after another could not be linked", () => {
    const openConnect = vi.fn();
    const { result } = renderAdder(openConnect);
    act(() => result.current.adder.add(pipelineBlock("predict"), "predict_1"));
    expect(openConnect).toHaveBeenCalledWith({ endpoint: { node: "predict_2", port: "items" }, side: "input" });
  });

  it("does not open the connect list for a block added at the view centre", () => {
    const openConnect = vi.fn();
    const { result } = renderAdder(openConnect);
    act(() => result.current.adder.add(pipelineBlock("predict")));
    expect(result.current.editing.document.nodes).toHaveLength(3);
    expect(openConnect).not.toHaveBeenCalled();
  });
});
