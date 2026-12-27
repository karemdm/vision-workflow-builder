import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { DangerSection } from "../../../src/projects/settings/DangerSection";
import { installFakeApi } from "../../helpers/api";
import { renderInRouter } from "../../helpers/render";
import { project } from "../../helpers/projects";
import { impact } from "../../helpers/settings";

describe("DangerSection", () => {
  it("opens the impact dialog, moves the project to the trash and goes to the project list", async () => {
    installFakeApi((request) => (request.method === "GET" ? impact() : project()));
    const { router } = renderInRouter(<DangerSection project={project()} />, { path: "/p/p1/settings" });
    expect(screen.getByRole("link", { name: "Open the trash" })).toHaveAttribute("href", "/settings/trash");
    await userEvent.click(screen.getByRole("button", { name: "Move project to the trash" }));
    expect(await screen.findByRole("dialog", { name: "Move project “Street cameras” to the trash?" })).toBeInTheDocument();
    await screen.findByText(/1 image/);
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Move to trash" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
    expect(await screen.findByText("Street cameras moved to the trash.")).toBeInTheDocument();
  });

  it("keeps the project when the dialog is cancelled", async () => {
    installFakeApi(() => impact());
    renderInRouter(<DangerSection project={project()} />);
    await userEvent.click(screen.getByRole("button", { name: "Move project to the trash" }));
    await userEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
