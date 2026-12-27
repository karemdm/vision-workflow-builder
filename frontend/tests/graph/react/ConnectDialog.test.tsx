import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ConnectDialog, type ConnectChoice, type ConnectDialogProps } from "../../../src/graph/react/ConnectDialog";
import { renderWithProviders } from "../../helpers/render";

/** A choice of a port of another block. */
const choice = (node: string, ok: boolean, extra: Partial<ConnectChoice> = {}): ConnectChoice => ({
  endpoint: { node, port: "in" },
  label: `${node} › in (detections)`,
  ok,
  notes: [],
  ...extra,
});

/** Renders the dialog with handlers. */
function renderDialog(props: Partial<ConnectDialogProps> = {}) {
  const handlers = { onChoose: vi.fn(), onDisconnect: vi.fn(), onClose: vi.fn() };
  renderWithProviders(<ConnectDialog title="Connect out (A) to…" choices={[]} current={[]} {...handlers} {...props} />);
  return handlers;
}

describe("ConnectDialog", () => {
  it("opens on the first compatible choice with its notes; choosing it connects and closes", () => {
    const first = choice("B", true, { notes: ["replaces C › out"] });
    const { onChoose, onClose } = renderDialog({ choices: [first, choice("D", true)] });
    const dialog = screen.getByRole("dialog", { name: "Connect out (A) to…" });
    const option = within(dialog).getByRole("button", { name: /^B › in \(detections\)/ });
    expect(option).toHaveTextContent("replaces C › out");
    expect(option).toHaveFocus();
    fireEvent.click(option);
    expect(onChoose).toHaveBeenCalledWith(first);
    expect(onClose).toHaveBeenCalled();
  });

  it("lists the current connections under a heading, each with Disconnect", () => {
    const { onDisconnect } = renderDialog({ current: [{ id: "e1", label: "C › out" }] });
    expect(screen.getByRole("heading", { name: "Current connections" })).toBeVisible();
    const current = screen.getByRole("list", { name: "Current connections" });
    expect(current).toHaveTextContent("C › out");
    fireEvent.click(within(current).getByRole("button", { name: "Disconnect" }));
    expect(onDisconnect).toHaveBeenCalledWith("e1");
  });

  it("shows the incompatible choices with their reason on request", () => {
    renderDialog({ choices: [choice("B", true), choice("D", false, { reason: "Needs boolean." }), choice("E", false, { reason: "Needs image." })] });
    const toggle = screen.getByRole("button", { name: "Show the others (2)" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    expect(screen.getByText("Needs boolean.")).toBeInTheDocument();
    expect(screen.getByText("Needs image.")).toBeInTheDocument();
    expect(toggle).toHaveTextContent("Hide the others");
    expect(toggle).toHaveAttribute("aria-expanded", "true");
  });

  it("says when no port of another block fits", () => {
    renderDialog({ choices: [choice("D", false, { reason: "Needs boolean." })] });
    expect(screen.getByText("No port of another block fits this one.")).toBeInTheDocument();
  });

  it("renders nothing when closed", () => {
    renderDialog({ title: null });
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
