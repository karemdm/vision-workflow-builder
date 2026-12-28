import { render, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useFocusFirstInvalid, useStepFocus } from "../../../src/blocks/import_data/importFocus";

describe("useStepFocus", () => {
  it("calls the handler on every step but moves the focus only when the step changes", () => {
    const { container } = render(
      <div>
        <h2 data-step-heading tabIndex={-1}>
          Heading
        </h2>
      </div>,
    );
    const heading = container.querySelector("h2");
    const onChange = vi.fn();
    const { rerender } = renderHook(({ step }) => useStepFocus(step, onChange), { initialProps: { step: "source" } });
    expect(onChange).toHaveBeenCalledOnce();
    expect(heading).not.toHaveFocus();
    rerender({ step: "settings" });
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(heading).toHaveFocus();
  });
});

describe("useFocusFirstInvalid", () => {
  it("focuses the first invalid field of a form after each failed attempt, not before", () => {
    const { container } = render(
      <form>
        <input aria-label="a" />
        <input aria-label="b" aria-invalid="true" />
        <input aria-label="c" aria-invalid="true" />
      </form>,
    );
    const { rerender } = renderHook(({ attempt }) => useFocusFirstInvalid(attempt), { initialProps: { attempt: 0 } });
    expect(container.querySelector("[aria-label='b']")).not.toHaveFocus();
    rerender({ attempt: 1 });
    expect(container.querySelector("[aria-label='b']")).toHaveFocus();
  });
});
