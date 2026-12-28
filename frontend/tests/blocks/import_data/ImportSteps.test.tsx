import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_FORM } from "../../../src/blocks/import_data/importForm";
import { SettingsStep, SourceStep, type StepProps } from "../../../src/blocks/import_data/ImportSteps";
import { task } from "../../helpers/data";
import { renderInRouter } from "../../helpers/render";

/** Props of a step with spies. */
function props(overrides: Partial<StepProps> = {}): StepProps {
  return { form: DEFAULT_FORM, errors: {}, onChange: vi.fn(), onContinue: vi.fn(), ...overrides };
}

describe("SourceStep", () => {
  it("asks for the path with the accepted formats, and continues on submit", async () => {
    const step = props();
    renderInRouter(<SourceStep {...step} />);
    expect(screen.getByText(/Accepted: jpg, jpeg, png/)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Folder or video path"), "x");
    expect(step.onChange).toHaveBeenCalledWith("path", "x");
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(step.onContinue).toHaveBeenCalledOnce();
  });

  it.each([
    ["required", "This field is required."],
    ["pathUnsafe", "This path is not allowed or is outside the folders the app may read."],
  ] as const)("shows the %s error next to the path", (code, text) => {
    renderInRouter(<SourceStep {...props({ errors: { path: code } })} />);
    expect(screen.getByLabelText("Folder or video path")).toHaveAccessibleDescription(new RegExp(text.replace(/\./g, "\\.")));
  });
});

describe("SettingsStep", () => {
  it("offers a new task with its name and images per job, and goes back to Source", async () => {
    const step = props({ backTo: { search: "?step=source" } });
    renderInRouter(<SettingsStep {...step} tasks={[task()]} />);
    expect(screen.getByRole("radio", { name: "A new task" })).toBeChecked();
    await userEvent.type(screen.getByLabelText("Images per job"), "0");
    expect(step.onChange).toHaveBeenCalledWith("jobSize", "500");
    await userEvent.click(screen.getByRole("radio", { name: "An existing task" }));
    expect(step.onChange).toHaveBeenCalledWith("target", "existing");
    expect(screen.getByRole("link", { name: "Back" })).toHaveAttribute("href", "/?step=source");
  });

  it("offers no existing task while the project has none", () => {
    renderInRouter(<SettingsStep {...props()} tasks={[]} />);
    expect(screen.getByRole("radio", { name: "An existing task (none yet)" })).toBeDisabled();
  });

  it("picks the existing task, says its job size is kept, and shows its error", async () => {
    const step = props({ form: { ...DEFAULT_FORM, target: "existing" }, errors: { taskId: "required" } });
    renderInRouter(<SettingsStep {...step} tasks={[task()]} />);
    expect(screen.queryByLabelText("Images per job")).not.toBeInTheDocument();
    const select = screen.getByLabelText("Task");
    expect(select).toHaveAccessibleDescription("This field is required.");
    await userEvent.selectOptions(select, "Site photos");
    expect(step.onChange).toHaveBeenCalledWith("taskId", "t1");
  });

  it("switches the video frames between by time and every Nth frame", async () => {
    const step = props({ form: { ...DEFAULT_FORM, sampling: "every_nth" } });
    renderInRouter(<SettingsStep {...step} tasks={[]} />);
    expect(screen.getByLabelText("Keep every Nth frame")).toHaveAccessibleDescription("1 keeps every frame.");
    await userEvent.click(screen.getByRole("radio", { name: "By time (frames per second)" }));
    expect(step.onChange).toHaveBeenCalledWith("sampling", "time");
  });

  it("keeps the advanced options closed, and sets the frame format and what the next blocks read", async () => {
    const step = props();
    renderInRouter(<SettingsStep {...step} tasks={[]} />);
    expect(screen.getByText("Advanced settings").closest("details")).not.toHaveAttribute("open");
    await userEvent.selectOptions(screen.getByLabelText("Frame format"), "png");
    await userEvent.selectOptions(screen.getByLabelText("Blocks after this one read"), "last_run");
    expect(step.onChange).toHaveBeenCalledWith("frameFormat", "png");
    expect(step.onChange).toHaveBeenCalledWith("output", "last_run");
  });

  it("offers For prediction only, off by default, and says what it changes", async () => {
    const step = props();
    renderInRouter(<SettingsStep {...step} tasks={[]} />);
    const option = screen.getByRole("checkbox", { name: "For prediction only" });
    expect(option).not.toBeChecked();
    expect(option).toHaveAccessibleDescription("These images only receive predictions and stay out of the measure set and out of Annotate's queue.");
    await userEvent.click(option);
    expect(step.onChange).toHaveBeenCalledWith("predictOnly", true);
  });

  it("disables every field when the form is read-only", () => {
    renderInRouter(<SettingsStep {...props({ disabled: true })} tasks={[]} />);
    expect(screen.getByLabelText("Images per job")).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: "For prediction only" })).toBeDisabled();
    expect(screen.getByLabelText("Frame format")).toBeDisabled();
  });
});
