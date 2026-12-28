import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SamplePicker } from "../../../src/inference-graph/sample/SamplePicker";
import { installFakeApi, type FakeRequest } from "../../helpers/api";
import { envelope, item, paged, task } from "../../helpers/data";
import { renderInRouter } from "../../helpers/render";
import { SAMPLE } from "../../helpers/sample";

/** What the fake server holds: tasks, and items by task and cursor. */
function installData(tasks = [task({ id: "t1", name: "March" }), task({ id: "t2", name: "April" })], failItems = false): void {
  installFakeApi((request: FakeRequest) => {
    const path = request.url.pathname;
    if (path.endsWith("/tasks")) {
      return paged(tasks);
    }
    if (failItems) {
      return envelope(500, "internal_error");
    }
    const taskId = path.split("/")[4];
    const cursor = request.url.searchParams.get("cursor");
    if (taskId === "t2") {
      return paged([]);
    }
    return cursor === null ? paged([item({ id: "i1", source_name: "a.jpg" })], { next_cursor: "c2" }) : paged([item({ id: "i2", source_name: "b.jpg", kind: "frame", frame_index: 3 })]);
  });
}

/** Renders the open picker. */
function renderPicker(onPick = vi.fn(), onClose = vi.fn()) {
  renderInRouter(<SamplePicker open projectId="demo" current={null} onClose={onClose} onPick={onPick} />);
  return { onPick, onClose };
}

describe("SamplePicker", () => {
  it("picks an image of a task, page by page, and gives its shown fields", async () => {
    installData();
    const { onPick, onClose } = renderPicker();
    const use = screen.getByRole("button", { name: "Use this image" });
    expect(use).toBeDisabled();
    fireEvent.click(await screen.findByRole("button", { name: "Next page" }));
    fireEvent.click(await screen.findByRole("radio", { name: "b.jpg" }));
    fireEvent.click(use);
    expect(onPick).toHaveBeenCalledWith({ id: "i2", source_name: "b.jpg", kind: "frame", frame_index: 3 });
    expect(onClose).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Previous page" }));
    expect(await screen.findByRole("radio", { name: "a.jpg" })).toBeInTheDocument();
  });

  it("switches task and says when it has no images", async () => {
    installData();
    renderPicker();
    fireEvent.change(await screen.findByRole("combobox", { name: "Task" }), { target: { value: "t2" } });
    expect(await screen.findByText("This task has no images.")).toBeInTheDocument();
  });

  it("links to the import without tasks", async () => {
    installData([]);
    renderPicker();
    expect(await screen.findByText("Import images first.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Import images" })).toHaveAttribute("href", "/p/demo/data/import");
  });

  it("offers to retry when the images cannot be loaded", async () => {
    installData(undefined, true);
    renderPicker();
    expect(await screen.findByRole("alert", undefined, { timeout: 15000 })).toHaveTextContent("The images could not be loaded.");
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("starts with the item in use checked", async () => {
    installData();
    renderInRouter(<SamplePicker open projectId="demo" current={SAMPLE} onClose={vi.fn()} onPick={vi.fn()} />);
    expect(await screen.findByRole("radio", { name: "a.jpg" })).toBeChecked();
  });
});
