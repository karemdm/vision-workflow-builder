import { useRef, useState, type ReactNode } from "react";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { ProjectSummary } from "../../../src/projects/list/listApi";
import { UNDO_MS, useAfterTrash } from "../../../src/projects/list/useAfterTrash";
import { installFakeApi, requests } from "../../helpers/api";
import { renderWithProviders } from "../../helpers/render";
import { envelope, is, project, summary } from "../../helpers/projects";

const A = summary({ id: "a", name: "Alpha" });
const B = summary({ id: "b", name: "Bravo" });
const C = summary({ id: "c", name: "Charlie" });

/** Rows, a button that reports the move of Bravo, and one that refreshes the rows to the list after the move. */
function Harness({ items: first, after = [] }: { items: ProjectSummary[]; after?: ProjectSummary[] }): ReactNode {
  const search = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState(first);
  const afterTrash = useAfterTrash(items, search);
  return (
    <div>
      <input ref={search} aria-label="search" />
      <button type="button" onClick={() => afterTrash(B)}>
        moved
      </button>
      <button type="button" onClick={() => setItems(after)}>
        refresh
      </button>
      {items.map((item) => (
        <div key={item.id} data-project-id={item.id}>
          <a href={`/${item.id}`}>{item.name}</a>
        </div>
      ))}
    </div>
  );
}

describe("useAfterTrash", () => {
  it("shows a toast with Undo that restores the project", async () => {
    installFakeApi(() => project());
    renderWithProviders(<Harness items={[A, B, C]} />);
    await userEvent.click(screen.getByRole("button", { name: "moved" }));
    expect(screen.getByText("Project “Bravo” moved to the Trash.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(requests.some((request) => is(request, "POST", "/projects/b/restore"))).toBe(true));
    expect(await screen.findByText("Project “Bravo” restored.")).toBeInTheDocument();
    expect(UNDO_MS).toBe(10_000);
  });

  it("tells why the restore failed, such as a name taken", async () => {
    installFakeApi(() => envelope(409, "project_name_taken", { name: "Bravo" }));
    renderWithProviders(<Harness items={[A, B, C]} />);
    await userEvent.click(screen.getByRole("button", { name: "moved" }));
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByText(/Another active project is already named/)).toBeInTheDocument();
  });

  it("moves the focus to the next row once the row has left the list", async () => {
    renderWithProviders(<Harness items={[A, B, C]} after={[A, C]} />);
    await userEvent.click(screen.getByRole("button", { name: "moved" }));
    expect(screen.getByRole("link", { name: "Bravo" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "refresh" }));
    await waitFor(() => expect(screen.getByRole("link", { name: "Charlie" })).toHaveFocus());
  });

  it("falls back to the previous row when the moved one was last", async () => {
    renderWithProviders(<Harness items={[A, B]} after={[A]} />);
    await userEvent.click(screen.getByRole("button", { name: "moved" }));
    await userEvent.click(screen.getByRole("button", { name: "refresh" }));
    await waitFor(() => expect(screen.getByRole("link", { name: "Alpha" })).toHaveFocus());
  });

  it("falls back to the search when no row is left", async () => {
    renderWithProviders(<Harness items={[B]} after={[]} />);
    await userEvent.click(screen.getByRole("button", { name: "moved" }));
    await userEvent.click(screen.getByRole("button", { name: "refresh" }));
    await waitFor(() => expect(screen.getByRole("textbox", { name: "search" })).toHaveFocus());
  });
});
