import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { PlanPreviewDialog, type PlanPreviewDialogProps } from "../../src/pipeline/PlanPreviewDialog";
import type { PlanBlock } from "../../src/pipeline/pipelineRunApi";
import { renderWithProviders } from "../helpers/render";

const off = { gpu: false, human: false, weights: false, licence: false };

/** Import → Train → Review; Export is up to date. */
const PLAN: PlanBlock[] = [
  { block_id: "import", will_run: true, reasons: ["params_changed"], flags: off },
  { block_id: "train", will_run: true, reasons: ["upstream_will_run"], flags: { ...off, gpu: true } },
  { block_id: "review", will_run: true, reasons: ["never_run"], flags: { ...off, human: true } },
  { block_id: "export", will_run: false, reasons: ["up_to_date"], flags: off },
];
const TITLES: Record<string, string> = { import: "Import", train: "Train", review: "Review", export: "Export" };

/** Renders the preview of {@link PLAN} with spies. */
function show(overrides: Partial<PlanPreviewDialogProps> = {}) {
  const props: PlanPreviewDialogProps = {
    title: "Run the pipeline?",
    plan: PLAN,
    links: [
      ["import", "train"],
      ["train", "review"],
    ],
    name: (id) => TITLES[id] ?? id,
    busy: false,
    onRun: vi.fn(),
    onClose: vi.fn(),
    ...overrides,
  };
  renderWithProviders(<PlanPreviewDialog {...props} />);
  return props;
}

const row = (title: string) => screen.getByRole("checkbox", { name: title }).closest("li") as HTMLElement;

describe("PlanPreviewDialog", () => {
  it("lists the blocks that will run, ticked and in order, with why and what they need, and the reused ones below", () => {
    show();
    const list = screen.getByRole("list", { name: "Blocks that will run" });
    expect(within(list).getAllByRole("checkbox").map((box) => [box.getAttribute("aria-label") ?? box.closest("label")?.textContent, (box as HTMLInputElement).checked])).toEqual([
      ["Import", true],
      ["Train", true],
      ["Review", true],
    ]);
    expect(row("Import")).toHaveTextContent("settings changed");
    expect(row("Train")).toHaveTextContent("a block before it runsUses the GPU");
    expect(row("Review")).toHaveTextContent("Waits for you");
    expect(screen.getByText("Up to date, its output is reused: Export.")).toBeInTheDocument();
  });

  it("unticking a block skips it and the blocks after it, says so, and runs without them", async () => {
    const { onRun } = show();
    await userEvent.click(screen.getByRole("checkbox", { name: "Train" }));
    expect(within(row("Train")).getByText("Skipped")).toBeInTheDocument();
    expect(within(row("Review")).getByText("Skipped")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Import" })).toBeChecked();
    expect(within(screen.getByRole("dialog")).getByRole("status")).toHaveTextContent("Train and 1 block after it skipped.");
    await userEvent.click(screen.getByRole("button", { name: "Run 1 block" }));
    expect(onRun).toHaveBeenCalledWith(["train", "review"]);
  });

  it("ticking a block again ticks the blocks before it", async () => {
    show();
    await userEvent.click(screen.getByRole("checkbox", { name: "Import" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Review" }));
    expect(screen.getAllByRole("checkbox").every((box) => (box as HTMLInputElement).checked)).toBe(true);
    expect(within(screen.getByRole("dialog")).getByRole("status")).toHaveTextContent("Review and 2 blocks before it ticked.");
  });

  it("cannot run with nothing ticked, and closes on Cancel", async () => {
    const { onRun, onClose } = show();
    await userEvent.click(screen.getByRole("checkbox", { name: "Import" }));
    expect(screen.getByText("Tick at least one block to run.")).toBeInTheDocument();
    const run = screen.getByRole("button", { name: "Run 0 blocks" });
    expect(run).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onRun).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("does not send Run twice while the run starts", async () => {
    const { onRun } = show({ busy: true });
    await userEvent.click(screen.getByRole("button", { name: "Run 3 blocks" }));
    expect(onRun).not.toHaveBeenCalled();
  });
});
