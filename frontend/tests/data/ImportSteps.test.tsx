import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { SettingsStep, SourceStep, type StepProps } from "../../src/data/ImportSteps";
import { DEFAULT_FORM } from "../../src/data/importForm";
import { renderInRouter } from "../helpers/render";

/** Props of a step with spies. */
function props(overrides: Partial<StepProps> = {}): StepProps {
  return { form: DEFAULT_FORM, errors: {}, onChange: vi.fn(), onContinue: vi.fn(), ...overrides };
}

describe("SourceStep", () => {
  it("asks for the path with the folder and video hints, and continues on submit", async () => {
    const step = props();
    renderInRouter(<SourceStep {...step} />);
    expect(screen.getByText(/A folder: every image/)).toBeInTheDocument();
    expect(screen.getByText(/A video file: frames/)).toBeInTheDocument();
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
  it("starts with 50 items per job, recursive on and the advanced settings collapsed", () => {
    renderInRouter(<SettingsStep {...props()} />);
    expect(screen.getByLabelText("Items per job")).toHaveValue("50");
    expect(screen.getByLabelText("Include subfolders")).toBeChecked();
    expect(screen.getByText("Advanced settings").closest("details")).not.toHaveAttribute("open");
  });

  it("opens the advanced settings when one has an error", () => {
    renderInRouter(<SettingsStep {...props({ errors: { nearDuplicateDistance: "nonNegative" } })} />);
    expect(screen.getByText("Advanced settings").closest("details")).toHaveAttribute("open");
    expect(screen.getByLabelText("Near-duplicate distance")).toBeInvalid();
  });

  it("reports edits of text, checkbox and frame format", async () => {
    const step = props();
    renderInRouter(<SettingsStep {...step} />);
    await userEvent.type(screen.getByLabelText("Task name"), "a");
    await userEvent.click(screen.getByLabelText("Include subfolders"));
    await userEvent.selectOptions(screen.getByLabelText("Frame format"), "png");
    expect(step.onChange).toHaveBeenCalledWith("name", "a");
    expect(step.onChange).toHaveBeenCalledWith("recursive", false);
    expect(step.onChange).toHaveBeenCalledWith("frameFormat", "png");
  });

  it("links back to the previous step", () => {
    renderInRouter(<SettingsStep {...props({ backTo: { search: "?step=source" } })} />);
    expect(screen.getByRole("link", { name: "Back" })).toHaveAttribute("href", "/?step=source");
  });
});
