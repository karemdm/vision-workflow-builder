import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../src/api/client";
import { ImportConfirmStep, type ImportConfirmStepProps } from "../../src/data/ImportConfirmStep";
import { DEFAULT_FORM, toRequest } from "../../src/data/importForm";
import { installFakeApi } from "../helpers/api";
import { envelope, preview } from "../helpers/data";
import { renderInRouter } from "../helpers/render";

/** Props of the step with spies. */
function props(overrides: Partial<ImportConfirmStepProps> = {}): ImportConfirmStepProps {
  return {
    projectId: "demo",
    request: toRequest({ ...DEFAULT_FORM, path: "/data" }),
    startError: null,
    starting: false,
    onStart: vi.fn(),
    stepTo: (step) => ({ search: `?step=${step}` }),
    onFieldError: vi.fn(),
    ...overrides,
  };
}

describe("ImportConfirmStep", () => {
  it("shows the counts, the estimates and the samples of a folder, then starts the import", async () => {
    installFakeApi(() => preview());
    const step = props();
    renderInRouter(<ImportConfirmStep {...step} />);
    expect(await screen.findByText("120 supported files, 3 not supported")).toBeInTheDocument();
    expect(screen.getByText("120 items")).toBeInTheDocument();
    expect(screen.getByText("3 jobs")).toBeInTheDocument();
    expect(screen.getByText("5 MB")).toBeInTheDocument();
    expect(screen.getByText("b/c.jpg")).toBeInTheDocument();
    expect(screen.queryByText("Duration")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Import" }));
    expect(step.onStart).toHaveBeenCalledOnce();
  });

  it("shows the facts of a video", async () => {
    const video = { width: 1920, height: 1080, fps: 30, duration_s: 125, frame_count: 3750, rotation: 0 };
    installFakeApi(() => preview({ kind: "video", files: 1, unsupported: 0, video, samples: [] }));
    renderInRouter(<ImportConfirmStep {...props()} />);
    expect(await screen.findByText("1,920 × 1,080 at 30 fps")).toBeInTheDocument();
    expect(screen.getByText("2:05")).toBeInTheDocument();
    expect(screen.getByText("3,750 frames")).toBeInTheDocument();
    expect(screen.queryByText("Samples")).not.toBeInTheDocument();
  });

  it.each([
    [true, true],
    [false, false],
    [undefined, false],
  ])("shows the partial-estimate notice only when truncated is %s", async (truncated, shown) => {
    installFakeApi(() => preview({ truncated }));
    renderInRouter(<ImportConfirmStep {...props()} />);
    await screen.findByText("120 items");
    expect(screen.queryByText(/covers only part of the source/) !== null).toBe(shown);
  });

  it("replaces Import with Import running and a link to the progress while an import is running", async () => {
    installFakeApi(() => preview());
    renderInRouter(<ImportConfirmStep {...props({ runningTo: { search: "?step=confirm&activity=a1" } })} />);
    await screen.findByText("120 items");
    expect(screen.queryByRole("button", { name: "Import" })).not.toBeInTheDocument();
    expect(screen.getByText("Import running")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View progress" })).toHaveAttribute("href", "/?step=confirm&activity=a1");
  });

  it("keeps Import disabled until the preview is in and while starting", async () => {
    installFakeApi(() => preview());
    const { unmount } = renderInRouter(<ImportConfirmStep {...props()} />);
    expect(screen.getByRole("button", { name: "Import" })).toBeDisabled();
    await screen.findByText("120 items");
    expect(screen.getByRole("button", { name: "Import" })).toBeEnabled();
    unmount();
    installFakeApi(() => preview());
    renderInRouter(<ImportConfirmStep {...props({ starting: true })} />);
    await screen.findByText("120 items");
    expect(screen.getByRole("button", { name: "Import" })).toBeDisabled();
  });

});

describe("ImportConfirmStep refusals", () => {
  it("sends a refused path back to the Source step", async () => {
    installFakeApi(() => envelope(400, "path_unsafe", { field: "path" }));
    const step = props();
    renderInRouter(<ImportConfirmStep {...step} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("This path is not allowed.");
    await userEvent.click(screen.getByRole("link", { name: "Fix the path" }));
    expect(step.onFieldError).toHaveBeenCalledOnce();
  });

  it("sends a refused setting back to the Settings step", async () => {
    installFakeApi(() => envelope(422, "validation_error", { errors: [{ loc: ["body", "job_size"] }] }));
    renderInRouter(<ImportConfirmStep {...props()} />);
    expect(await screen.findByRole("link", { name: "Fix the settings" })).toHaveAttribute("href", "/?step=settings");
  });

  it("offers Try again for an error that is not about a field", async () => {
    installFakeApi(() => envelope(409, "project_archived"));
    renderInRouter(<ImportConfirmStep {...props()} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("This project is archived");
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("shows the error of the start attempt", async () => {
    installFakeApi(() => preview());
    renderInRouter(<ImportConfirmStep {...props({ startError: new ApiError(0, "network_error", "x") })} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not reach the server.");
  });

  it("uses the generic message for an unknown error", async () => {
    installFakeApi(() => preview());
    renderInRouter(<ImportConfirmStep {...props({ startError: new Error("x") })} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("The server could not do this.");
  });
});
