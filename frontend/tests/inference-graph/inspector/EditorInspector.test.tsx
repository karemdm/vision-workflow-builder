import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect, type ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { EditorInspector, useInspectorPanel } from "../../../src/inference-graph/inspector/EditorInspector";
import { useGraphEditor } from "../../../src/inference-graph/useGraphEditor";
import type { WorkflowDocument } from "../../../src/inference-graph/workflowApi";
import { BUILTINS, currentEditor, inspectorEditor, installInspectorApi } from "../../helpers/inspector";
import { renderInRouter } from "../../helpers/render";
import { edge, node, workflowDocument, workflowVersion } from "../../helpers/workflow";

const doc = workflowDocument([node("d", "detect@1", { class_set: [] }), node("n", "nms@1", { ui: { label: "Merge" } })], [edge("d", "n")]);

/** The editor page's inspector wiring, with a canvas block that takes Enter and buttons that change the selection. */
function Harness({ document, layout }: { document: WorkflowDocument; layout: "column" | "drawer" }): ReactNode {
  const editor = useGraphEditor(document, BUILTINS, false);
  const panel = useInspectorPanel(editor);
  useEffect(() => {
    inspectorEditor.current = editor;
  });
  return (
    <div className="wf-editor">
      <div data-wf-region="canvas">
        <button type="button" className="react-flow__node" data-id="n" onKeyDown={panel.onKeyDown}>
          Canvas block
        </button>
        <button type="button" className="react-flow__node" data-id="d">
          Detect block
        </button>
      </div>
      <button type="button" onClick={() => panel.reopen("d")}>
        Tap detect
      </button>
      <button type="button" onClick={() => editor.setSelection({ nodes: new Set(["d"]), edges: new Set() })}>
        Select detect
      </button>
      <button type="button" onClick={() => editor.setSelection({ nodes: new Set(["d", "n"]), edges: new Set() })}>
        Select both
      </button>
      <EditorInspector editor={editor} blocks={BUILTINS} version={workflowVersion(3, document)} projectId="demo" panel={panel} layout={layout} />
    </div>
  );
}

/**
 * Renders the harness.
 * @param layout - The inspector layout.
 * @returns The render result.
 */
function renderHarness(layout: "column" | "drawer") {
  installInspectorApi();
  return renderInRouter(<Harness document={doc} layout={layout} />, { path: "/p/demo/workflow" });
}

describe("EditorInspector", () => {
  it("closes with ✕ for the current selection only and opens again when the selection changes", async () => {
    const user = userEvent.setup();
    renderHarness("column");
    await user.click(screen.getByRole("button", { name: "Select detect" }));
    expect(screen.getByRole("complementary", { name: /^Block settings: / })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Close block settings" }));
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Select both" }));
    expect(screen.getByRole("heading", { name: "2 blocks selected" })).toBeInTheDocument();
  });

  it("selects a canvas block on Enter, opens the inspector and focuses its first field", async () => {
    const user = userEvent.setup();
    renderHarness("column");
    await user.click(screen.getByRole("button", { name: "Select detect" }));
    await user.click(screen.getByRole("button", { name: "Close block settings" }));
    screen.getByRole("button", { name: "Canvas block" }).focus();
    await user.keyboard("{Enter}");
    expect([...currentEditor().selection.nodes]).toEqual(["n"]);
    const region = await screen.findByRole("complementary", { name: "Block settings: Merge" });
    expect(region).toContainElement(document.activeElement as HTMLElement);
  });

  it("shows a drawer on tablets only while one block is selected", async () => {
    const user = userEvent.setup();
    renderHarness("drawer");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Select detect" }));
    expect(screen.getByRole("dialog", { name: /^Block settings: / })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Select both" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("keeps only the drawer's own ✕, gives the focus back to the block on Esc and opens again on a tap of that block", async () => {
    const user = userEvent.setup();
    renderHarness("drawer");
    await user.click(screen.getByRole("button", { name: "Select detect" }));
    const drawer = screen.getByRole("dialog", { name: /^Block settings: / });
    expect(screen.queryByRole("button", { name: "Close block settings" })).not.toBeInTheDocument();
    expect(within(drawer).getAllByRole("button", { name: "Close" })).toHaveLength(1);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Detect block" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Tap detect" }));
    expect(screen.getByRole("dialog", { name: /^Block settings: / })).toBeInTheDocument();
  });
});
