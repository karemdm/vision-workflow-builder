import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ImportConfirmStep, type ImportConfirmStepProps } from "../../../src/blocks/import_data/ImportConfirmStep";
import { DEFAULT_FORM, toPreviewRequest } from "../../../src/blocks/import_data/importForm";
import { installFakeApi } from "../../helpers/api";
import { envelope, preview, task } from "../../helpers/data";
import { renderInRouter } from "../../helpers/render";

/** Props of the step with spies. */
function props(overrides: Partial<ImportConfirmStepProps> = {}): ImportConfirmStepProps {
  return {
    projectId: "demo",
    request: toPreviewRequest({ ...DEFAULT_FORM, path: "/data" }),
    task: undefined,
    predictOnly: false,
    stepTo: (step) => ({ search: `?step=${step}` }),
    onFieldError: vi.fn(),
    onImport: vi.fn(),
    busy: false,
    ...overrides,
  };
}

describe("ImportConfirmStep", () => {
  it("shows the counts, the plan and the samples of a folder, then imports", async () => {
    installFakeApi(() => preview());
    const step = props();
    renderInRouter(<ImportConfirmStep {...step} />);
    expect(await screen.findByText("120 supported files, 3 not supported")).toBeInTheDocument();
    expect(screen.getByText("3 jobs of up to 50 images.")).toBeInTheDocument();
    expect(screen.getByText("5 MB")).toBeInTheDocument();
    expect(screen.getByText("b/c.jpg")).toBeInTheDocument();
    expect(screen.queryByText("Duration")).not.toBeInTheDocument();
    expect(screen.queryByText(/For prediction only/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Import 120 images" }));
    expect(step.onImport).toHaveBeenCalledOnce();
  });

  it("notes an import for prediction only", async () => {
    installFakeApi(() => preview());
    renderInRouter(<ImportConfirmStep {...props({ predictOnly: true })} />);
    expect(await screen.findByRole("note")).toHaveTextContent("For prediction only: these images only receive predictions");
  });

  it("says one job holds every image of a small import", async () => {
    installFakeApi(() => preview({ estimated_items: 12, estimated_jobs: 1 }));
    renderInRouter(<ImportConfirmStep {...props()} />);
    expect(await screen.findByText("One job with all 12 images.")).toBeInTheDocument();
  });

  it("says which jobs are added at the end of an existing task", async () => {
    installFakeApi(() => preview());
    renderInRouter(<ImportConfirmStep {...props({ task: task() })} />);
    expect(await screen.findByText("Adds 3 jobs at the end of Site photos (jobs 4–6).")).toBeInTheDocument();
  });

  it("shows the facts and the frame plan of a video", async () => {
    const video = { width: 1920, height: 1080, fps: 30, duration_s: 125, frame_count: 3750, rotation: 0 };
    installFakeApi(() => preview({ kind: "video", files: 1, unsupported: 0, video, samples: [] }));
    renderInRouter(<ImportConfirmStep {...props()} />);
    expect(await screen.findByText("1,920 × 1,080 at 30 fps")).toBeInTheDocument();
    expect(screen.getByText("2:05")).toBeInTheDocument();
    expect(screen.getByText("3,750 frames")).toBeInTheDocument();
    expect(screen.getByText("1 video → about 120 frames, 5 MB")).toBeInTheDocument();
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

  it("keeps Import disabled until the preview is in", async () => {
    installFakeApi(() => preview());
    renderInRouter(<ImportConfirmStep {...props()} />);
    expect(screen.getByRole("button", { name: "Import" })).toBeDisabled();
    expect(await screen.findByRole("button", { name: "Import 120 images" })).toBeEnabled();
  });

  it("keeps Import disabled while busy", async () => {
    installFakeApi(() => preview());
    renderInRouter(<ImportConfirmStep {...props({ busy: true })} />);
    expect(await screen.findByRole("button", { name: "Import 120 images" })).toBeDisabled();
  });

  it("keeps Import disabled when blocked, and says why", async () => {
    installFakeApi(() => preview());
    renderInRouter(<ImportConfirmStep {...props({ blocked: "Archived." })} />);
    const button = await screen.findByRole("button", { name: "Import 120 images" });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription("Archived.");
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

  it("sends a refused setting back to the What to bring step", async () => {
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

  it("uses the generic message for an unknown error", async () => {
    installFakeApi(() => envelope(500, "boom"));
    renderInRouter(<ImportConfirmStep {...props()} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("The server could not do this.");
  });
});
