import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TrashDialog } from "../../../src/projects/settings/TrashDialog";
import { installFakeApi, requests, type FakeHandler } from "../../helpers/api";
import { renderWithProviders } from "../../helpers/render";
import { envelope, project } from "../../helpers/projects";
import { impact } from "../../helpers/settings";

/** Renders the dialog over a fake API: the impact for GET, the handler for the move. */
function open(data = impact(), move: FakeHandler = () => project()) {
  installFakeApi((request) => (request.method === "GET" ? data : move(request)));
  const handlers = { onClose: vi.fn(), onMoved: vi.fn() };
  renderWithProviders(<TrashDialog project={project()} {...handlers} />);
  return handlers;
}

describe("TrashDialog", () => {
  it("says what goes with the project and moves it to the trash", async () => {
    const { onMoved } = open();
    expect(await screen.findByText("2 tasks")).toBeInTheDocument();
    expect(screen.getByText("1 item")).toBeInTheDocument();
    expect(screen.getByText("3 runs")).toBeInTheDocument();
    expect(screen.getByText("1 MB of files")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Move project to the trash" }));
    await waitFor(() => expect(onMoved).toHaveBeenCalled());
    expect(requests.some((request) => request.method === "POST" && request.url.pathname === "/api/v1/projects/p1/trash")).toBe(true);
  });

  it("cannot be confirmed before the impact is known or while an activity runs", async () => {
    open(impact({ active_activities: 2 }));
    const button = screen.getByRole("button", { name: "Move project to the trash" });
    expect(button).toBeDisabled();
    expect(await screen.findByText(/2 activities of this project are running/)).toBeInTheDocument();
    expect(button).toBeDisabled();
  });

  it("shows the refusal of the server", async () => {
    open(impact(), () => envelope(409, "activity_running"));
    await screen.findByText("2 tasks");
    await userEvent.click(screen.getByRole("button", { name: "Move project to the trash" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("An activity of this project is running");
  });

  it("closes with Cancel", async () => {
    const { onClose } = open();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalled();
  });
});
