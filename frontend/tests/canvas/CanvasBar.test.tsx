import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { CanvasBar, type CanvasBarProps } from "../../src/canvas/CanvasBar";
import { EMPTY_DOCUMENT } from "../../src/canvas/canvasEdit";
import { useCanvasEditor, type CanvasEditing } from "../../src/canvas/useCanvasEditor";
import type { PipelineDocument } from "../../src/pipeline/pipelineApi";
import { renderWithProviders } from "../helpers/render";
import { IMPORT_PREDICT, PIPELINE_BLOCKS } from "../helpers/pipeline";

const editors: CanvasEditing[] = [];

/** The bar over a live canvas editor of a document. */
function Harness({ opened, ...props }: Partial<CanvasBarProps> & { opened: PipelineDocument }) {
  const editing = useCanvasEditor({ opened, catalogue: PIPELINE_BLOCKS, readOnly: false });
  editors.push(editing);
  return <CanvasBar mode="side" paletteOpen onTogglePalette={vi.fn()} onOpenDrawer={vi.fn()} listView={false} onToggleList={vi.fn()} editing={editing} dirty={false} onRemove={vi.fn()} {...props} />;
}

/** The editor of the last render. */
function editor(): CanvasEditing {
  return editors[editors.length - 1] as CanvasEditing;
}

describe("CanvasBar", () => {
  it("keeps Undo, Redo and Tidy up focusable but disabled when they have nothing to act on", () => {
    renderWithProviders(<Harness opened={EMPTY_DOCUMENT} />);
    expect(screen.getByRole("group", { name: "Edit" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Nothing to undo" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("button", { name: "Nothing to redo" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("button", { name: "Tidy up" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.queryByRole("button", { name: "Remove" })).not.toBeInTheDocument();
  });

  it("names Undo and Redo by the edit they act on", async () => {
    renderWithProviders(<Harness opened={IMPORT_PREDICT} />);
    await userEvent.click(screen.getByRole("button", { name: "Tidy up" }));
    await userEvent.click(screen.getByRole("button", { name: "Undo: tidy up" }));
    expect(screen.getByRole("button", { name: "Redo: tidy up" })).toHaveAttribute("aria-disabled", "false");
    expect(screen.getByRole("button", { name: "Nothing to undo" })).toBeInTheDocument();
  });

  it("offers Remove only with a selection", async () => {
    const onRemove = vi.fn();
    renderWithProviders(<Harness opened={IMPORT_PREDICT} onRemove={onRemove} />);
    act(() => editor().setSelection({ nodes: new Set(["predict_1"]), edges: new Set() }));
    await userEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(onRemove).toHaveBeenCalledOnce();
  });

  it("shows the unsaved cue, hides the edit group in the list view, and shows nothing on phones", () => {
    const { unmount } = renderWithProviders(<Harness opened={IMPORT_PREDICT} dirty listView />);
    expect(screen.getByText("Unsaved changes")).toHaveAttribute("role", "status");
    expect(screen.queryByRole("group", { name: "Edit" })).not.toBeInTheDocument();
    unmount();
    renderWithProviders(<Harness opened={IMPORT_PREDICT} mode="none" />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
