import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TrashBar } from "../../../src/projects/trash/TrashBar";
import { renderInRouter } from "../../helpers/render";

describe("TrashBar", () => {
  it("shows the count, the size and Empty the trash, which calls the handler", async () => {
    const onEmpty = vi.fn();
    renderInRouter(<TrashBar totals={{ count: 1, bytes: 2048 }} onEmpty={onEmpty} />);
    expect(screen.getByText("1 project · 2 kB")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Empty the trash" }));
    expect(onEmpty).toHaveBeenCalledOnce();
  });

  it.each([[undefined], [{ count: 0, bytes: 0 }]])("offers only the way back while the trash holds nothing (%j)", (totals) => {
    renderInRouter(<TrashBar totals={totals} onEmpty={vi.fn()} />);
    expect(screen.getByRole("link", { name: "Projects" })).toHaveAttribute("href", "/");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
