import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ProjectRow } from "../../../src/projects/list/ProjectRow";
import { renderInRouter } from "../../helpers/render";
import { summary } from "../../helpers/projects";

const NOW = Date.parse("2026-12-21T10:00:00Z");

/** Renders one row inside a table. */
function renderRow(overrides = {}, language: "en" | "pt" = "en") {
  const handlers = { onRename: vi.fn(), onArchive: vi.fn(), onUnarchive: vi.fn(), onTrash: vi.fn() };
  return renderInRouter(
    <table>
      <tbody>
        <ProjectRow project={summary(overrides)} now={NOW} {...handlers} />
      </tbody>
    </table>,
    { language },
  );
}

describe("ProjectRow", () => {
  it("links the name to the canvas and shows the description under it", () => {
    renderRow({ id: "p2", name: "Dock", description: "Cameras at the dock" });
    expect(screen.getByRole("link", { name: "Dock" })).toHaveAttribute("href", "/p/p2/canvas");
    expect(screen.getByText("Cameras at the dock")).toBeInTheDocument();
  });

  it("shows counts, the pipeline word, the last change and the disk use", () => {
    renderRow({ pipeline_state: "running", running_blocks: 2, bytes: 1_500_000_000 });
    const cells = within(screen.getByRole("row")).getAllByRole("cell").map((cell) => cell.textContent);
    expect(cells.slice(0, 7)).toEqual(["6", "12,400", "4", "—", "Running 2", "yesterday", "1.4 GB"]);
    expect(screen.getByText("12,400 items · 4 tasks")).toBeInTheDocument();
  });

  it("shows the labeled share once it exists", () => {
    renderRow({ labeled_share: 0.38 });
    expect(screen.getByText("38%")).toBeInTheDocument();
  });

  it("badges an archived project and names the menu after it", () => {
    renderRow({ archived: true, name: "Old" });
    expect(screen.getByText("Archived")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Actions for Old" })).toBeInTheDocument();
  });

  it("speaks Portuguese", () => {
    renderRow({ pipeline_state: "needs_run" }, "pt");
    expect(screen.getByText("Precisa executar")).toBeInTheDocument();
    expect(screen.getByText("12.400 itens · 4 tasks")).toBeInTheDocument();
  });
});
