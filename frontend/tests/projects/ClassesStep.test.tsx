import { useState } from "react";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ClassesStep } from "../../src/projects/ClassesStep";
import { emptyDraft, type WizardDraft } from "../../src/projects/wizardDraft";
import { renderWithProviders } from "../helpers/render";

/** Keeps the draft in state like the wizard does. */
function Harness({ initial, showProblems = false, serverError = null }: { initial: WizardDraft; showProblems?: boolean; serverError?: string | null }) {
  const [draft, setDraft] = useState(initial);
  return <ClassesStep draft={draft} onChange={(change) => setDraft({ ...draft, ...change })} showProblems={showProblems} serverError={serverError} />;
}

const withClasses = (...names: string[]): WizardDraft => ({
  ...emptyDraft(),
  classes: names.map((name, index) => ({ key: `k${index}`, name })),
});

describe("ClassesStep", () => {
  it("says there are no classes and adds a row that takes focus", async () => {
    renderWithProviders(<Harness initial={emptyDraft()} />);
    expect(screen.getByText("No classes yet.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Add class" }));
    expect(screen.getByLabelText("Class 1")).toHaveFocus();
  });

  it("flags a class name longer than the server accepts", () => {
    renderWithProviders(<Harness initial={withClasses("x".repeat(201))} showProblems />);
    expect(screen.getByLabelText("Class 1")).toHaveAccessibleDescription("A class name can have at most 200 characters.");
  });

  it("Enter in a row adds the next one", async () => {
    renderWithProviders(<Harness initial={withClasses("car")} />);
    await userEvent.type(screen.getByLabelText("Class 1"), "{Enter}");
    expect(screen.getByLabelText("Class 2")).toHaveFocus();
  });

  it("renames a row", async () => {
    renderWithProviders(<Harness initial={withClasses("car")} />);
    await userEvent.type(screen.getByLabelText("Class 1"), "s");
    expect(screen.getByLabelText("Class 1")).toHaveValue("cars");
  });

  it("removes a row and moves focus to Add class", async () => {
    renderWithProviders(<Harness initial={withClasses("car", "bus")} />);
    await userEvent.click(screen.getByRole("button", { name: "Remove class car" }));
    expect(screen.getAllByRole("textbox")).toHaveLength(1);
    expect(screen.getByLabelText("Class 1")).toHaveValue("bus");
    expect(screen.getByRole("button", { name: "Add class" })).toHaveFocus();
  });

  it("flags blank and repeated names only after the first try to move on", () => {
    const initial = withClasses("car", "", "Car");
    const { unmount } = renderWithProviders(<Harness initial={initial} />);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    unmount();
    renderWithProviders(<Harness initial={initial} showProblems />);
    expect(screen.getByLabelText("Class 2")).toHaveAccessibleDescription("Type a name for this class or remove it.");
    expect(screen.getByLabelText("Class 3")).toHaveAccessibleDescription("This name repeats an earlier class.");
  });

  it("shows the server's error about the list", () => {
    renderWithProviders(<Harness initial={withClasses("car")} serverError="The class “car” appears twice." />);
    expect(screen.getByRole("alert")).toHaveTextContent("appears twice");
  });
});
